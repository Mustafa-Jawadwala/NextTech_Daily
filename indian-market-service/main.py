"""
Indian market sidecar — lightweight HTTP layer over nse_client.py.

This is the process server/providers/indianMarket.js talks to. It exists
only to expose nse_client's async functions to the Node backend over
localhost HTTP; it is NOT the MCP protocol and is NOT exposed to browsers
(Node is the only client — see indianMarket.js and services/market.js).

Why FastAPI/uvicorn: nse_client keeps ONE persistent curl_cffi AsyncSession
guarded by a module-level asyncio.Lock, so every call must run on the same
event loop. uvicorn's single-loop ASGI model satisfies that directly (a sync
WSGI server would need a background-loop bridge). No other framework choice
is implied by nse_client — this is the minimal fit.

Contract with the Node layer (services/market.js reads these exact fields;
providers/indianMarket.js is a pass-through):
  GET /index/{name}    -> {index, last, changePercent, ...}
  GET /quote/{symbol}  -> {symbol, price, change, changePercent, ...}
  GET /indices         -> [{index, last, changePercent, ...}, ...]
  GET /gainers|/losers -> [{symbol, lastPrice, pChange}, ...]  (normalizeIndianMover)
  GET /sectors         -> [{sector, changePercent, last}, ...]
  GET /status          -> {marketState: [...]}  (NSE-native, pass-through)
  GET /history/{symbol}-> {data: [...]}          (pass-through)

Honesty rules (mirrors the Node side's toNumber/never-fake convention):
  - A missing/unparseable number becomes JSON null, NEVER 0. The Node layer
    filters nulls out of a section rather than charting a fake zero.
  - An upstream failure (nse_client raised) becomes HTTP 502 {"error": "..."}
    so indianMarket.js surfaces it as a real provider failure and market.js
    degrades that section — it is never papered over with invented data.
  - An empty-but-successful upstream result returns an empty array / nulls,
    which is a truthful "nothing to show", distinct from a failure.
"""

from __future__ import annotations

import asyncio
import hmac
import logging
import math
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

import nse_client

logger = logging.getLogger("indian-market-sidecar")

# Shared service-to-service secret. This sidecar is only ever called by the
# Node backend (providers/indianMarket.js), never by a browser, so a single
# opaque token is the right shape — not per-user auth. Read once at import.
#
# Fail-safe development behavior: if the token is NOT configured, the gate
# stays dormant (every request is accepted) so the local app keeps working
# without extra setup. A single value-free warning is logged so the dormant
# state is never silent. The token itself is NEVER logged or returned.
SERVICE_TOKEN = os.environ.get("INDIAN_MARKET_SERVICE_TOKEN", "").strip()

# Framework docs are disabled (openapi_url=None below), so these paths do not
# exist and always 404. They are exempted from the token gate so they resolve
# to a clean 404 rather than a 401 even when enforcement is on — a probe of a
# disabled docs path should reveal "not here", and it exposes no data either
# way. Every real endpoint (including /health) stays gated when a token is set.
_UNGATED_PATHS = frozenset({"/docs", "/redoc", "/openapi.json"})

if not SERVICE_TOKEN:
    logger.warning(
        "INDIAN_MARKET_SERVICE_TOKEN is not set: the X-Service-Token gate is "
        "DISABLED (local development mode, all requests accepted). Set the "
        "token in the deployed environment to require authenticated calls."
    )


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Warm NSE's session at boot, before Node ever calls.

    The very first NSE call pays a one-time cost: nse_client does a warm-up
    GET against nseindia.com + a 1s settle, serialized behind its session
    lock. On a slow NSE that can take 10-15s — far past the Node client's 8s
    axios timeout. Because market.js fires ~11 Indian calls concurrently on a
    cold cache, they'd all queue behind that warm-up and the whole Indian
    side would degrade on the first /api/market compute.

    So we prime the session in the background at startup (non-blocking, so
    uvicorn reports ready immediately). Per the run order — sidecar up first,
    then Node — the session is warm by the time the first request arrives.
    get_market_status is a cheap call that both warms the session and seeds
    its own cache. A warm-up failure is swallowed: it must never stop the
    service from starting (a real request will simply pay the cost then).
    """
    async def _warm():
        try:
            await nse_client.get_market_status()
        except Exception:  # noqa: BLE001 — best-effort; never block startup
            pass

    asyncio.create_task(_warm())
    yield


app = FastAPI(
    title="NextTechDaily Indian Market Sidecar",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
    lifespan=lifespan,
)


@app.middleware("http")
async def enforce_service_token(request: Request, call_next):
    """Reject any request lacking the shared X-Service-Token when a token is
    configured. Dormant (no-op) when INDIAN_MARKET_SERVICE_TOKEN is unset, so
    local development keeps working. Uses a constant-time compare so a wrong
    token can't be discovered by timing, and never echoes the token back.
    """
    if SERVICE_TOKEN and request.url.path not in _UNGATED_PATHS:
        provided = request.headers.get("X-Service-Token")
        # Missing header -> 401. Present header -> constant-time byte compare.
        if provided is None or not hmac.compare_digest(
            provided.encode("utf-8"), SERVICE_TOKEN.encode("utf-8")
        ):
            return JSONResponse(status_code=401, content={"error": "unauthorized"})
    return await call_next(request)

# A single call should never outlive the Node client's 8s axios timeout by
# much; this outer guard just stops a truly hung upstream from pinning the
# worker forever. nse_client already sets its own 15s per-request timeout.
CALL_TIMEOUT = 20


def _num(value):
    """Coerce an upstream value to float, or None if it isn't a real number.

    NSE (and the yfinance fallback) send numbers as bare floats, as strings
    like "1,234.50" or "-", and sometimes omit them entirely. Anything that
    isn't a genuine number becomes None so it serializes to JSON null — we
    never invent a 0 for missing data.
    """
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value) if math.isfinite(value) else None
    if isinstance(value, str):
        cleaned = value.replace(",", "").replace("%", "").strip()
        if cleaned in ("", "-", "--", "N/A", "NA"):
            return None
        try:
            parsed = float(cleaned)
        except ValueError:
            return None
        return parsed if math.isfinite(parsed) else None
    return None


async def _call(coro):
    """Run one nse_client coroutine under the outer timeout guard."""
    return await asyncio.wait_for(coro, timeout=CALL_TIMEOUT)


def _fail(label: str, exc: Exception) -> JSONResponse:
    """Honest upstream-failure response: HTTP 502 + a short {"error"} body.

    indianMarket.js reads err.response.data.error, so this surfaces as a real
    provider failure upstream (the section degrades) rather than fake data.
    The message is deliberately short — no traceback, no NSE internals.
    """
    if isinstance(exc, asyncio.TimeoutError):
        detail = f"{label} upstream timeout"
    else:
        detail = f"{label} upstream unavailable"
    return JSONResponse(status_code=502, content={"error": detail})


# ── normalizers: raw NSE/yfinance shapes -> the fields market.js reads ──

def _normalize_index(name: str, raw: dict) -> dict:
    """equity-stockIndices (or the allIndices fallback) metadata -> flat dict."""
    md = (raw or {}).get("metadata") or {}
    pct = md.get("percChange")
    if pct is None:
        pct = md.get("percentChange")
    return {
        "index": name,
        "last": _num(md.get("last")),
        "open": _num(md.get("open")),
        "high": _num(md.get("high")),
        "low": _num(md.get("low")),
        "previousClose": _num(md.get("previousClose")),
        "change": _num(md.get("change") if md.get("change") is not None else md.get("variation")),
        "changePercent": _num(pct),
    }


def _normalize_quote(symbol: str, raw: dict) -> dict:
    """quote-equity (or the yfinance fallback, same shape) -> flat dict."""
    raw = raw or {}
    info = raw.get("info") or {}
    pi = raw.get("priceInfo") or {}
    return {
        "symbol": info.get("symbol") or symbol.upper(),
        "companyName": info.get("companyName") or None,
        "price": _num(pi.get("lastPrice")),
        "change": _num(pi.get("change")),
        "changePercent": _num(pi.get("pChange")),
        "open": _num(pi.get("open")),
        "previousClose": _num(pi.get("close")),
    }


def _normalize_indices(raw: dict) -> list:
    out = []
    for idx in (raw or {}).get("data", []) or []:
        name = idx.get("index")
        if not name:
            continue
        out.append({
            "index": name,
            "last": _num(idx.get("last")),
            "changePercent": _num(idx.get("percentChange")),
            "change": _num(idx.get("variation")),
        })
    return out


# Sectoral NSE indices are the "NIFTY <SECTOR>" series (excluding the broad
# market / strategy indices). We keep only recognisable sector names so the
# Node side charts sectors, not every index NSE publishes.
_SECTOR_TOKENS = (
    "BANK", "IT", "PHARMA", "AUTO", "FMCG", "METAL", "REALTY", "MEDIA",
    "ENERGY", "FIN", "HEALTH", "CONSUMER", "OIL", "PSU", "PRIVATE", "INFRA",
)
_SECTOR_EXCLUDE = ("NIFTY 50", "NIFTY NEXT", "NIFTY 100", "NIFTY 200",
                   "NIFTY 500", "NIFTY MIDCAP", "NIFTY SMALLCAP", "NIFTY TOTAL")


def _normalize_sectors(raw: dict) -> list:
    out = []
    for idx in (raw or {}).get("data", []) or []:
        name = idx.get("index") or ""
        upper = name.upper()
        if not upper.startswith("NIFTY"):
            continue
        if any(upper.startswith(x) for x in _SECTOR_EXCLUDE):
            continue
        if not any(tok in upper for tok in _SECTOR_TOKENS):
            continue
        out.append({
            "sector": name,
            "changePercent": _num(idx.get("percentChange")),
            "last": _num(idx.get("last")),
        })
    return out


def _extract_movers(raw) -> list:
    """Flatten NSE live-analysis-variations into a flat movers list.

    That endpoint nests movers under several buckets (NIFTY, BANKNIFTY,
    SECGTR20, FOSec, ...), each a {"data": [...]} list. We walk the whole
    tree, collect every item that carries a symbol, de-dupe, and emit the
    field names normalizeIndianMover on the Node side accepts (symbol +
    lastPrice + pChange).
    """
    items = []

    def walk(node):
        if isinstance(node, dict):
            data = node.get("data")
            if isinstance(data, list):
                for it in data:
                    if isinstance(it, dict) and (it.get("symbol") or it.get("Symbol")):
                        items.append(it)
            for value in node.values():
                if isinstance(value, (dict, list)):
                    walk(value)
        elif isinstance(node, list):
            for value in node:
                walk(value)

    walk(raw)

    out, seen = [], set()
    for it in items:
        sym = it.get("symbol") or it.get("Symbol")
        if not sym or sym in seen:
            continue
        seen.add(sym)
        out.append({
            "symbol": sym,
            "lastPrice": _num(it.get("ltp") if it.get("ltp") is not None else it.get("lastPrice") or it.get("LTP")),
            "pChange": _num(it.get("perChange") if it.get("perChange") is not None else it.get("pChange")),
        })
    return out


# ── routes: exactly what providers/indianMarket.js calls, nothing more ──

@app.get("/health")
async def health():
    return {"ok": True}


@app.get("/status")
async def status():
    try:
        raw = await _call(nse_client.get_market_status())
    except Exception as exc:  # noqa: BLE001 — honest degrade, see _fail
        return _fail("status", exc)
    # Pass NSE-native marketState straight through — market.js reads it as-is.
    if not isinstance(raw, dict) or "marketState" not in raw:
        return {"marketState": []}
    return {"marketState": raw.get("marketState") or []}


@app.get("/indices")
async def indices():
    try:
        raw = await _call(nse_client.get_all_indices())
    except Exception as exc:  # noqa: BLE001
        return _fail("indices", exc)
    return _normalize_indices(raw)


@app.get("/index/{name}")
async def index(name: str):
    try:
        raw = await _call(nse_client.get_index_data(name))
    except Exception as exc:  # noqa: BLE001
        return _fail("index", exc)
    return _normalize_index(name, raw)


@app.get("/quote/{symbol}")
async def quote(symbol: str):
    try:
        raw = await _call(nse_client.get_quote(symbol))
    except Exception as exc:  # noqa: BLE001
        return _fail("quote", exc)
    return _normalize_quote(symbol, raw)


@app.get("/gainers")
async def gainers():
    try:
        raw = await _call(nse_client.get_gainers_losers())
    except Exception as exc:  # noqa: BLE001
        return _fail("gainers", exc)
    return _extract_movers(raw)


@app.get("/losers")
async def losers():
    try:
        raw = await _call(nse_client.get_top_losers())
    except Exception as exc:  # noqa: BLE001
        return _fail("losers", exc)
    return _extract_movers(raw)


@app.get("/sectors")
async def sectors():
    try:
        raw = await _call(nse_client.get_sector_performance())
    except Exception as exc:  # noqa: BLE001
        return _fail("sectors", exc)
    return _normalize_sectors(raw)


def _json_safe(node):
    """Recursively replace non-finite floats (NaN/Inf) with None.

    The yfinance history fallback can carry NaN cells (e.g. a holiday row),
    and Starlette's JSONResponse serializes with allow_nan=False, so an
    un-sanitized NaN would 500 the whole response. Null is the honest
    stand-in for a missing OHLC value — never 0.
    """
    if isinstance(node, float):
        return node if math.isfinite(node) else None
    if isinstance(node, dict):
        return {k: _json_safe(v) for k, v in node.items()}
    if isinstance(node, list):
        return [_json_safe(v) for v in node]
    return node


@app.get("/history/{symbol}")
async def history(symbol: str, from_date: str = "", to_date: str = "", type: str = "equity"):
    try:
        if type == "index":
            raw = await _call(nse_client.get_index_historical(symbol, from_date, to_date))
        else:
            raw = await _call(nse_client.get_historical(symbol, "EQ", from_date, to_date))
    except Exception as exc:  # noqa: BLE001
        return _fail("history", exc)
    # Pass through — nothing in market.js reshapes history; the Node layer
    # just forwards {data: [...]}. Guard only the outer type + NaN cells.
    if not isinstance(raw, dict):
        return {"data": []}
    return _json_safe(raw)
