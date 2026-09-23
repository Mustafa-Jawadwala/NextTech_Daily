import { useEffect, useState } from "react";
import { mapApiArticle } from "../lib/mapApiArticle";

/**
 * Queries the backend's filtered read path (/api/news?q=&category=&source=)
 * for the Explore page's search. Distinct from useNewsFeed on purpose:
 *
 *   - It only fires when there is an actual query (a term, a category, or a
 *     source). An empty Explore page makes NO request — no wasted fetch, no
 *     "everything" dump into the browser.
 *   - There is no polling and no per-keystroke fetching here; the caller drives
 *     it from committed URL params (?q=…), so a request happens once per search,
 *     not once per keystroke.
 *   - The backend does the matching against the whole stored dataset, so this
 *     reaches far more than the ~50 the default feed loads — the frontend never
 *     pulls the entire database down to filter locally.
 *
 * Results are mapped through the same mapApiArticle adapter as the feed, so a
 * story looks identical in search results, the feed, and its detail page.
 */
export function useNewsSearch({ q = "", category = "", source = "" }) {
  const [results, setResults] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const term = q.trim();
  const cat = category.trim();
  const src = source.trim();
  const active = Boolean(term || (cat && cat !== "all") || src);

  useEffect(() => {
    if (!active) {
      setResults([]);
      setError(null);
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setError(null);

    const params = new URLSearchParams();
    if (term) params.set("q", term);
    if (cat && cat !== "all") params.set("category", cat);
    if (src) params.set("source", src);

    fetch(`/api/news?${params.toString()}`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        if (cancelled) return;
        setResults(Array.isArray(data.results) ? data.results.map(mapApiArticle) : []);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err.message);
        setResults([]);
        console.warn("[NextTech Daily] Search fetch failed:", err);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [term, cat, src, active]);

  return { results, isLoading, error, active };
}
