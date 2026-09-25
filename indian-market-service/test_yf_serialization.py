"""
Regression test for the yfinance quote-fallback serialization (_yf_quote_lock).

Why this exists: NSE's quote-equity endpoint is blocked for this client, so
every /quote falls through to the yfinance fallback, and server/services/
market.js fires the five INDIAN_TECH_SYMBOLS quotes concurrently. Yahoo
rate-limits CONCURRENT requests from one IP server-side — measured cold, five
at once took ~10.5s (past Node's 8s provider timeout), versus ~4.8s when
serialized. `_yf_quote` therefore gates the fallback behind an asyncio.Lock so
concurrent quote callers hit Yahoo one at a time.

This test locks that invariant in WITHOUT touching the network: it injects a
fake `yfinance` whose `Ticker.info` sleeps briefly while recording how many
calls overlap, forces the fallback by making the NSE `_fetch` raise, then fires
five concurrent get_quote() calls and asserts the observed peak overlap is 1
(fully serialized). Pure stdlib — no new dependency, no real HTTP.

Run: python test_yf_serialization.py   (exit 0 = pass, 1 = fail)
"""

from __future__ import annotations

import asyncio
import sys
import threading
import time
import types


def _install_fake_yfinance(tracker: dict) -> None:
    """Register a stand-in `yfinance` module that records call overlap.

    `_yf_quote`'s inner `_blocking` does `import yfinance as yf` and reads
    `yf.Ticker(sym).info`. We give it a fake whose `.info` sleeps 100ms while
    bumping a shared counter, so if two quotes were ever in flight at once the
    peak counter would exceed 1.
    """
    lock = threading.Lock()

    class _FakeTicker:
        def __init__(self, symbol: str):
            self._symbol = symbol

        @property
        def info(self) -> dict:
            with lock:
                tracker["active"] += 1
                tracker["peak"] = max(tracker["peak"], tracker["active"])
            try:
                time.sleep(0.1)  # simulate the ~1s Yahoo round-trip, compressed
            finally:
                with lock:
                    tracker["active"] -= 1
            return {
                "longName": f"{self._symbol} Ltd",
                "regularMarketPrice": 100.0,
                "regularMarketChange": 1.0,
                "regularMarketChangePercent": 1.0,
                "regularMarketOpen": 99.0,
                "regularMarketPreviousClose": 99.0,
                "regularMarketDayHigh": 101.0,
                "regularMarketDayLow": 98.0,
                "fiftyTwoWeekHigh": 120.0,
                "fiftyTwoWeekLow": 80.0,
                "regularMarketVolume": 1000,
            }

    fake = types.ModuleType("yfinance")
    fake.Ticker = _FakeTicker  # type: ignore[attr-defined]
    sys.modules["yfinance"] = fake


async def _run() -> bool:
    tracker = {"active": 0, "peak": 0}
    _install_fake_yfinance(tracker)

    import nse_client
    import cache

    cache.clear()  # start from a cold cache so nothing is served from memory

    # Force the fallback: make the NSE path raise so get_quote() drops to yfinance.
    async def _raise(*_a, **_k):
        raise Exception("NSE quote-equity blocked (simulated)")

    original_fetch = nse_client._fetch
    nse_client._fetch = _raise  # type: ignore[assignment]
    try:
        symbols = ["TCS", "INFY", "HCLTECH", "WIPRO", "TECHM"]
        t0 = time.perf_counter()
        results = await asyncio.gather(*(nse_client.get_quote(s) for s in symbols))
        elapsed = time.perf_counter() - t0
    finally:
        nse_client._fetch = original_fetch  # type: ignore[assignment]

    ok = True

    # 1) The lock must have serialized the fallback: never more than one in flight.
    if tracker["peak"] != 1:
        print(f"FAIL: peak concurrent yfinance calls = {tracker['peak']} (expected 1)")
        ok = False
    else:
        print(f"PASS: yfinance fallback serialized (peak overlap = {tracker['peak']})")

    # 2) Serialized 5 x ~0.1s should take >= ~0.5s; concurrent would be ~0.1s.
    #    This guards against the lock being silently removed (which would let
    #    them overlap and finish far faster).
    if elapsed < 0.45:
        print(f"FAIL: 5 quotes finished in {elapsed:.3f}s — too fast to be serialized")
        ok = False
    else:
        print(f"PASS: 5 serialized quotes took {elapsed:.3f}s (>= ~0.5s as expected)")

    # 3) Each call still returns the unchanged quote shape the sidecar normalizes.
    for sym, r in zip(symbols, results):
        pi = (r or {}).get("priceInfo") or {}
        if (r.get("info", {}).get("symbol") != sym) or pi.get("lastPrice") != 100.0:
            print(f"FAIL: {sym} returned unexpected shape: {r}")
            ok = False
    else:
        if ok:
            print("PASS: all five quotes returned the expected shape")

    return ok


if __name__ == "__main__":
    passed = asyncio.run(_run())
    print("\n[OK] SERIALIZATION TEST PASSED" if passed else "\n[FAIL] SERIALIZATION TEST FAILED")
    sys.exit(0 if passed else 1)
