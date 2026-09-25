"""
Minimal async-aware TTL cache for the Indian market sidecar.

`nse_client.py` decorates each of its data functions with `@cached(ttl=N)`
(e.g. quotes 60s, gainers/losers 120s, indices/status/history 300s). This
module provides that decorator — nothing more. It is deliberately the same
contract the ported functions were written against (a per-function TTL that
throttles how often we hit NSE), NOT a second caching strategy: the Node
layer (server/services/marketCache.js) keeps its own separate envelope cache
for /api/market. This one exists purely so the sidecar "doesn't hammer NSE
unnecessarily" (an identical set of index/quote calls inside the TTL window
is served from memory here).

Design notes:
  - In-memory only (a dict keyed by function name + call args). The process
    is a long-lived sidecar, so a plain dict is sufficient and avoids a disk
    dependency; entries simply expire by wall-clock TTL.
  - Async-aware: nse_client's functions are coroutines, so the wrapper is a
    coroutine too. Only *successful* results are cached — a raised exception
    (provider unavailable / timeout) is never stored, so the very next call
    retries the upstream rather than serving a cached failure.
  - Single-flight per key: concurrent callers awaiting the same cold key
    share one in-flight upstream call instead of each firing their own,
    matching nse_client's own "one warm-up under concurrency" intent.
"""

from __future__ import annotations

import asyncio
import functools
import time

_store: dict[str, tuple[float, object]] = {}   # key -> (expires_at_monotonic, value)
_inflight: dict[str, asyncio.Future] = {}       # key -> future for a call in progress


def _make_key(name: str, args: tuple, kwargs: dict) -> str:
    parts = [name]
    parts.extend(str(a) for a in args)
    parts.extend(f"{k}={v}" for k, v in sorted(kwargs.items()))
    return "|".join(parts)


def cached(ttl: int):
    """Decorator: cache an async function's successful result for `ttl` seconds."""

    def decorator(fn):
        @functools.wraps(fn)
        async def wrapper(*args, **kwargs):
            key = _make_key(fn.__name__, args, kwargs)
            now = time.monotonic()

            entry = _store.get(key)
            if entry is not None and entry[0] > now:
                return entry[1]

            # Single-flight: if another coroutine is already fetching this key,
            # await its result instead of launching a duplicate upstream call.
            existing = _inflight.get(key)
            if existing is not None:
                return await existing

            loop = asyncio.get_event_loop()
            fut: asyncio.Future = loop.create_future()
            _inflight[key] = fut
            try:
                value = await fn(*args, **kwargs)
                _store[key] = (time.monotonic() + ttl, value)
                fut.set_result(value)
                return value
            except Exception as exc:  # never cache a failure — retry next call
                fut.set_exception(exc)
                raise
            finally:
                _inflight.pop(key, None)

        return wrapper

    return decorator


def clear() -> None:
    """Test helper — drop all cached entries."""
    _store.clear()
    _inflight.clear()
