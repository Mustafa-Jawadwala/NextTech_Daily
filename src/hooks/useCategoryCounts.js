import { useEffect, useState } from "react";

/**
 * Fetches REAL per-category article totals from the backend
 * (/api/categories), which computes them with a single grouped MongoDB
 * aggregation over the entire collection. This is deliberately NOT derived
 * from useNewsFeed / the /api/news feed: that feed is the newest-50 (or one
 * paginated page), so counting it only ever reflects what's currently loaded
 * in the browser, not what's stored. The Categories page needs the database
 * total, independent of feed pagination.
 *
 * Returns `counts` as a plain id->number map (e.g. { ai: 330, tech: 631 }),
 * keyed by the canonical stored category id, so a caller can look up its own
 * UI category id and default to 0 when a category has no stored articles.
 * Fetched once on mount; reflects the database state at request time.
 */
export function useCategoryCounts() {
  const [counts, setCounts] = useState({});
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const res = await fetch("/api/categories");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (cancelled) return;

        const map = {};
        (data.categories || []).forEach((c) => {
          if (c && typeof c.category === "string") map[c.category] = c.count;
        });
        setCounts(map);
      } catch (err) {
        if (!cancelled) {
          setError(err.message);
          setCounts({});
        }
        console.warn("[NextTech Daily] Category counts fetch failed:", err);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, []);

  return { counts, isLoading, error };
}
