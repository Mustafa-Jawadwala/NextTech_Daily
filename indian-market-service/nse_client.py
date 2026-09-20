"""
NSE data client — adapted directly from the tested indian-market-mcp
project (`src/indian_market_mcp/sources/nse.py`). This file keeps ONLY
what NextTechDaily's Market page needs:

  get_quote, get_index_data, get_all_indices, get_market_status,
  get_gainers_losers, get_top_losers, get_historical,
  get_index_historical, get_sector_performance

...plus the internal plumbing those functions depend on:
  - a single reused curl_cffi AsyncSession with Chrome impersonation
  - NSE session initialization (warm-up GET before the first real call)
  - 403 -> session refresh -> retry-once handling
  - Yahoo Finance (yfinance) fallback for quote/history
  - the same per-function disk-cache TTLs as the original, tuned
    against NSE's real rate limit (see README)

Deliberately NOT included (out of scope for this integration): search,
derivatives/option chains, FII/DII, advances/declines, IPOs, ETFs,
corporate actions, SGBs, currency, shareholding, board meetings,
announcements, NIFTY 500 list, financial results, and everything
broker-related. None of the MCP/FastMCP tool-registration layer is
imported here — these are plain async functions, called directly.
"""

from __future__ import annotations

import asyncio
from urllib.parse import urlencode

from curl_cffi.requests import AsyncSession

from cache import cached

BASE = "https://www.nseindia.com"
API = f"{BASE}/api"
# curl_cffi's AsyncSession has NO default timeout — a request against a
# host that silently drops the connection (rather than actively
# refusing) can otherwise hang indefinitely. Since session (re)init is
# now serialized behind _session_lock (see below), an unbounded hang
# here wouldn't just stall one request, it would stall every concurrent
# request waiting on that lock. 15s is generous for NSE's normal
# response time while still failing fast on a truly dead connection.
REQUEST_TIMEOUT = 15

_session: AsyncSession | None = None
_initialized = False
# Guards session (re)initialization. FastAPI/uvicorn runs a single event
# loop but handles many requests concurrently; without this lock, several
# coroutines can all observe `_initialized is False` at once (e.g. right
# after startup, or right after a 403 resets it) and each fire their own
# warm-up GET + 1s sleep against NSE in parallel — wasted requests against
# an already rate-limited host, and a real race on `_session`/`_initialized`.
# A plain asyncio.Lock (not a queue/semaphore/etc — this is a single-loop,
# single-process service, so nothing fancier is warranted) makes only the
# first caller actually do the warm-up; everyone else just waits for it.
_session_lock = asyncio.Lock()


async def _init_session() -> AsyncSession:
    global _session, _initialized
    async with _session_lock:
        # Re-check inside the lock: another coroutine may have already
        # finished initializing while we were waiting for the lock.
        if _session is None:
            _session = AsyncSession(impersonate="chrome")
        if not _initialized:
            await _session.get(BASE, timeout=REQUEST_TIMEOUT)
            _initialized = True
            await asyncio.sleep(1)
        return _session


async def _get_session() -> AsyncSession:
    if _session is not None and _initialized:
        return _session
    return await _init_session()


async def _fetch(path: str, params: dict | None = None) -> dict:
    global _initialized
    session = await _get_session()
    url = f"{API}/{path}"
    if params:
        url = f"{url}?{urlencode(params)}"
    resp = await session.get(url, timeout=REQUEST_TIMEOUT)
    if resp.status_code == 403:
        _initialized = False
        session = await _get_session()
        resp = await session.get(url, timeout=REQUEST_TIMEOUT)
    if resp.status_code != 200:
        raise Exception(f"NSE API error {resp.status_code} for {path}")
    return resp.json()


# ── Stock Quote (NSE blocked -> use yfinance) ─────────────────

@cached(ttl=60)
async def get_quote(symbol: str) -> dict:
    try:
        return await _fetch("quote-equity", {"symbol": symbol.upper()})
    except Exception:
        return await _yf_quote(symbol)


async def _yf_quote(symbol: str) -> dict:
    import yfinance as yf

    ticker = yf.Ticker(f"{symbol.upper()}.NS")
    info = ticker.info
    return {
        "info": {
            "companyName": info.get("longName", info.get("shortName", "")),
            "industry": info.get("industry", ""),
            "symbol": symbol.upper(),
        },
        "priceInfo": {
            "lastPrice": info.get("regularMarketPrice") or info.get("currentPrice"),
            "change": info.get("regularMarketChange"),
            "pChange": info.get("regularMarketChangePercent"),
            "open": info.get("regularMarketOpen") or info.get("open"),
            "close": info.get("regularMarketPreviousClose") or info.get("previousClose"),
            "intraDayHighLow": {
                "max": info.get("regularMarketDayHigh") or info.get("dayHigh"),
                "min": info.get("regularMarketDayLow") or info.get("dayLow"),
            },
            "weekHighLow": {
                "max": info.get("fiftyTwoWeekHigh"),
                "min": info.get("fiftyTwoWeekLow"),
            },
        },
        "securityWiseDP": {
            "quantityTraded": info.get("regularMarketVolume") or info.get("volume"),
        },
    }


# ── Index Data (NSE blocked -> extract from allIndices) ───────

@cached(ttl=60)
async def get_index_data(index: str) -> dict:
    try:
        return await _fetch("equity-stockIndices", {"index": index})
    except Exception:
        all_data = await get_all_indices()
        for idx in all_data.get("data", []):
            if idx.get("index", "").upper() == index.upper():
                return {
                    "metadata": {
                        "last": idx.get("last"),
                        "open": idx.get("open"),
                        "high": idx.get("high"),
                        "low": idx.get("low"),
                        "previousClose": idx.get("previousClose"),
                        "change": idx.get("variation"),
                        "percChange": idx.get("percentChange"),
                    },
                    "advance": {},
                    "data": [],
                }
        return {"metadata": {}, "data": [], "error": f"Index {index} not found"}


@cached(ttl=300)
async def get_all_indices() -> dict:
    return await _fetch("allIndices")


@cached(ttl=300)
async def get_market_status() -> dict:
    return await _fetch("marketStatus")


@cached(ttl=120)
async def get_gainers_losers() -> dict:
    return await _fetch("live-analysis-variations", {"index": "gainers"})


@cached(ttl=120)
async def get_top_losers() -> dict:
    return await _fetch("live-analysis-variations", {"index": "losers"})


@cached(ttl=300)
async def get_historical(symbol: str, series: str = "EQ", from_date: str = "", to_date: str = "") -> dict:
    params = {"symbol": symbol.upper(), "series": f'["{series}"]'}
    if from_date:
        params["from"] = from_date
    if to_date:
        params["to"] = to_date
    try:
        return await _fetch("historical/cm/equity", params)
    except Exception:
        return _yf_historical(symbol, from_date, to_date)


def _yf_historical(symbol: str, from_date: str = "", to_date: str = "") -> dict:
    import yfinance as yf

    ticker = yf.Ticker(f"{symbol.upper()}.NS")
    kwargs = {"period": "6mo"}
    if from_date and to_date:
        parts_from = from_date.split("-")
        parts_to = to_date.split("-")
        if len(parts_from) == 3 and len(parts_to) == 3:
            kwargs = {
                "start": f"{parts_from[2]}-{parts_from[1]}-{parts_from[0]}",
                "end": f"{parts_to[2]}-{parts_to[1]}-{parts_to[0]}",
            }
    df = ticker.history(**kwargs)
    data = []
    for idx, row in df.iterrows():
        data.append(
            {
                "CH_TIMESTAMP": idx.strftime("%Y-%m-%d"),
                "CH_OPENING_PRICE": round(row["Open"], 2),
                "CH_TRADE_HIGH_PRICE": round(row["High"], 2),
                "CH_TRADE_LOW_PRICE": round(row["Low"], 2),
                "CH_CLOSING_PRICE": round(row["Close"], 2),
                "CH_TOT_TRADED_QTY": int(row["Volume"]),
            }
        )
    return {"data": data}


@cached(ttl=300)
async def get_index_historical(index: str, from_date: str = "", to_date: str = "") -> dict:
    params = {"indexType": index}
    if from_date:
        params["from"] = from_date
    if to_date:
        params["to"] = to_date
    try:
        return await _fetch("historical/indicesHistory", params)
    except Exception:
        return {"data": {"indexCloseOnlineRecords": []}, "error": "Index history temporarily unavailable."}


@cached(ttl=120)
async def get_sector_performance() -> dict:
    return await _fetch("allIndices")
