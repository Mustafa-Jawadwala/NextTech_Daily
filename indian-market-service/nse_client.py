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

# Serializes the yfinance quote fallback. Measured fact: Yahoo rate-limits
# CONCURRENT requests from one IP server-side — firing the five tech quotes
# at once took ~10.5s (each throttled), versus ~1.4s each when issued one at
# a time (~7s total, no throttle). NSE's quote-equity is blocked for this
# client so every /quote falls through to yfinance, and market.js fires five
# at once, so without this gate the cold burst is throttled past Node's 8s
# timeout. This gates ONLY the yfinance fallback path — the fast NSE index/
# gainers/losers/sector calls stay fully concurrent (this is targeted, not
# blanket serialization). Combined with to_thread the gated call still runs
# off the event loop, so the loop stays free for other sections while a quote
# waits its ~1.4s.
_yf_quote_lock = asyncio.Lock()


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
    # yfinance is a synchronous, blocking library (it uses `requests`, not
    # asyncio). Calling `ticker.info` directly inside this coroutine would
    # block the sidecar's SINGLE event loop for the whole ~1.5s network
    # round-trip, stalling every other concurrent section, so we run it in a
    # worker thread (asyncio.to_thread) to keep the loop free. On top of that
    # we serialize under _yf_quote_lock: NSE quote-equity is blocked for this
    # client, so all five INDIAN_TECH_SYMBOLS quotes fall through to yfinance,
    # and market.js fires them at once. Measured cold, five CONCURRENT yfinance
    # quotes hit Yahoo's per-IP throttle (~10.5s); serialized they are ~1.4s
    # each (~7s), so the gate trades useless "parallelism" for avoiding the
    # throttle. The loop stays free during each thread call, so the fast NSE
    # sections still complete concurrently. Shape returned is unchanged.
    def _blocking() -> dict:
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

    async with _yf_quote_lock:
        return await asyncio.to_thread(_blocking)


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
    # NSE spells the losers bucket "loosers" (double-o) on this endpoint.
    # Passing "losers" returns {"data": "Missing index or key."} — an empty
    # result, not an error — so the losers section silently came up blank.
    return await _fetch("live-analysis-variations", {"index": "loosers"})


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
        # Same reason as _yf_quote: _yf_historical is blocking yfinance
        # work, so run it off the event loop rather than stalling it.
        return await asyncio.to_thread(_yf_historical, symbol, from_date, to_date)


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
