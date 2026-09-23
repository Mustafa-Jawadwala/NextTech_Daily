import { useEffect, useState } from "react";

/**
 * Fetches the market snapshot from the backend (/api/market) once on mount.
 *
 * The endpoint already does all the hard work server-side: every section
 * (overview, techWatch, aiWatch, signals, whyIsItMoving, marketMovingNews)
 * is independently cached and wrapped in a
 * `{ status, provider, mode?, updatedAt, message, data }` envelope, and the
 * whole response RESOLVES even when individual upstreams are down — a failed
 * section shows up as `status: "not_updated"`, never as a failed request
 * (see server/services/market.js). So this hook is a thin fetch adapter: it
 * surfaces the raw envelope and lets <MarketPulse> decide how to present
 * updated / stale / empty sections. There is no polling and no mock
 * fallback — Market Pulse is a compact glanceable widget, not a live
 * terminal.
 */
export function useMarket() {
  const [market, setMarket] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const res = await fetch("/api/market");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (cancelled) return;
        setMarket(data);
      } catch (err) {
        if (!cancelled) {
          setError(err.message);
          setMarket(null);
        }
        console.warn("[NextTech Daily] Market fetch failed:", err);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, []);

  return { market, isLoading, error };
}
