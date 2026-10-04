import { useEffect, useState } from "react";
import { mapApiArticle } from "../lib/mapApiArticle";

/**
 * Resolves a list of bookmarked article ids into full article objects by
 * asking the backend for them in ONE batched request (POST /api/news/by-ids —
 * a single MongoDB `{ id: { $in } }` lookup) rather than one request per
 * bookmark. Bookmarks can reference stories that have aged out of the
 * newest-N feed, so the feed itself can't be filtered to find them.
 *
 * Preserves the incoming `ids` order (newest-saved first, as the Bookmarks
 * context provides it). Ids the backend doesn't return — an article deleted
 * from MongoDB — are dropped, so a stale bookmark degrades to "not shown"
 * instead of crashing the page.
 *
 * Returns { articles, isLoading, error }.
 */
export function useBookmarkedArticles(ids) {
  const [articles, setArticles] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  // Stable primitive dependency so re-renders with an equal id list don't refetch.
  const key = JSON.stringify(ids);

  useEffect(() => {
    if (!Array.isArray(ids) || ids.length === 0) {
      setArticles([]);
      setIsLoading(false);
      setError(null);
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setError(null);

    async function load() {
      try {
        const res = await fetch("/api/news/by-ids", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (cancelled) return;

        // Preserve the saved-order of `ids`; drop ids with no surviving article.
        const byId = new Map((data.results || []).map((item) => [item.id, mapApiArticle(item)]));
        setArticles(ids.map((id) => byId.get(id)).filter(Boolean));
      } catch (err) {
        if (!cancelled) {
          setError(err.message);
          setArticles([]);
        }
        console.warn("[NextTech Daily] Bookmarked articles fetch failed:", err);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
    // `key` is the JSON of `ids`; depending on it (not the array identity)
    // refetches only when the id set actually changes, not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return { articles, isLoading, error };
}
