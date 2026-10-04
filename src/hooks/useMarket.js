import { useEffect, useState } from "react";

/**
 * Fetches the market snapshot from the backend (/api/market).
 *
 * The endpoint already does all the hard work server-side: every section
 * (overview, techWatch, aiWatch, signals, whyIsItMoving, marketMovingNews)
 * is independently cached and wrapped in a
 * `{ status, provider, mode?, updatedAt, message, data }` envelope, and the
 * whole response RESOLVES even when individual upstreams are down — a failed
 * section shows up as `status: "not_updated"`, never as a failed request
 * (see server/services/market.js). So this hook is a thin fetch adapter: it
 * surfaces the raw envelope and lets <MarketPulse> decide how to present
 * updated / stale / empty sections. There is no polling and no mock fallback
 * — Market Pulse is a compact glanceable widget, not a live terminal.
 *
 * SHARED CLIENT CACHE (module-level, below): the Market page body AND the
 * dashboard's <MarketPulse> rail card both call useMarket(). Without
 * coordination each mount — plus React 18 StrictMode's double-invoke in dev,
 * plus every re-navigation back to a market surface — would fire its own
 * identical GET /api/market. We dedupe two ways:
 *   1. `inFlight` — concurrent consumers mounting together share ONE request
 *      instead of racing two identical ones.
 *   2. `cache` (TTL) — a re-mount within CACHE_TTL_MS reuses the last result
 *      synchronously (no skeleton flash, no refetch), so Market Pulse doesn't
 *      refetch on every navigation. The TTL is short enough that the glanceable
 *      widget stays honest; the backend's per-section staleness flags still
 *      drive the "showing previous data" note.
 * This is a pure client-side request-coalescing layer: the envelope shape and
 * every section's semantics are passed through untouched.
 */

const CACHE_TTL_MS = 60_000;

// Module-level, shared across every useMarket() consumer for the tab's lifetime.
let cache = null; // { data, at } — last successful snapshot + when it landed
let inFlight = null; // Promise<data> while a request is open, else null

function isFresh() {
  return cache && Date.now() - cache.at < CACHE_TTL_MS;
}

// One coalesced fetch: concurrent callers get the same promise; the result is
// cached on success. A failure clears inFlight (so the next mount retries) and
// does NOT poison the cache.
function fetchMarket() {
  if (inFlight) return inFlight;
  inFlight = fetch("/api/market")
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then((data) => {
      cache = { data, at: Date.now() };
      return data;
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

export function useMarket() {
  // Seed synchronously from a fresh cached snapshot so a quick re-navigation
  // shows data immediately instead of a skeleton + duplicate request.
  const seeded = isFresh() ? cache.data : null;
  const [market, setMarket] = useState(seeded);
  const [isLoading, setIsLoading] = useState(!seeded);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;

    if (isFresh()) {
      // Cache hit — reuse it, fire no request.
      setMarket(cache.data);
      setError(null);
      setIsLoading(false);
      return () => {
        cancelled = true;
      };
    }

    setIsLoading(true);
    fetchMarket()
      .then((data) => {
        if (cancelled) return;
        setMarket(data);
        setError(null);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err.message);
          setMarket(null);
        }
        console.warn("[NextTech Daily] Market fetch failed:", err);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return { market, isLoading, error };
}
