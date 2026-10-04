import { useCallback, useEffect, useRef, useState } from "react";
import { mapApiArticle } from "../lib/mapApiArticle";

const DEFAULT_LIMIT = 24;

/**
 * Cursor-paginated news feed for the Dashboard grid.
 *
 * Unlike the shared useNewsFeed (which loads a single newest-N snapshot for the
 * editorial picks), this hook walks the WHOLE stored dataset one page at a time
 * via the backend's keyset cursor: an initial page on mount / category change,
 * then loadMore() appends the next page until `hasMore` is false. The browser
 * only ever holds the pages the reader has explicitly loaded — no prefetch, no
 * auto-fetching the entire database.
 *
 * `category` is the filter context. "all" (or "") is the complete dataset; any
 * other value is a single-category feed. Changing it fully RESETS the feed
 * (aborts the in-flight request, clears results, resets cursor + hasMore) and
 * fetches the first page of the new context — so a Tech cursor is never reused
 * for AI, and switching tabs never appends across categories.
 *
 * Stale-response safety: every request carries the generation token that was
 * current when it was issued (bumped on each reset), and an AbortController
 * cancels the previous request. A response whose token is stale is dropped, so
 * a slow Tech response can't overwrite the AI feed after the user switches.
 *
 * Cross-page de-duplication: the article `id` is the key; ids already rendered
 * are filtered out before appending, so a story never renders twice even if the
 * dataset shifts under an active session.
 */
export function usePaginatedNews({ category = "all", limit = DEFAULT_LIMIT } = {}) {
  const [articles, setArticles] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [error, setError] = useState(null);
  const [hasMore, setHasMore] = useState(true);

  const cursorRef = useRef(null);
  const seenIdsRef = useRef(new Set());
  const genRef = useRef(0);
  const abortRef = useRef(null);
  const loadingRef = useRef(false); // guards overlapping loadMore clicks

  const fetchPage = useCallback(
    async (gen, { append }) => {
      // Abort any request still in flight from a previous call/generation.
      if (abortRef.current) abortRef.current.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      loadingRef.current = true;

      const params = new URLSearchParams();
      params.set("limit", String(limit));
      if (category && category !== "all") params.set("category", category);
      if (append && cursorRef.current) params.set("cursor", cursorRef.current);

      try {
        const res = await fetch(`/api/news?${params.toString()}`, { signal: controller.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();

        // A newer generation started while this was awaiting — drop the result.
        if (gen !== genRef.current) return;

        const incoming = Array.isArray(data.results) ? data.results.map(mapApiArticle) : [];
        const seen = seenIdsRef.current;
        const fresh = incoming.filter((a) => a.id && !seen.has(a.id));
        fresh.forEach((a) => seen.add(a.id));

        setArticles((prev) => (append ? [...prev, ...fresh] : fresh));
        cursorRef.current = data.nextCursor || null;
        setHasMore(Boolean(data.hasMore) && Boolean(data.nextCursor));
        setError(null);
      } catch (err) {
        if (err.name === "AbortError") return; // superseded — not a real error
        if (gen !== genRef.current) return;
        setError(err.message || "Unable to load stories.");
        if (!append) setArticles([]);
      } finally {
        if (gen === genRef.current) {
          loadingRef.current = false;
          setIsLoading(false);
          setIsLoadingMore(false);
        }
      }
    },
    [category, limit]
  );

  // Full reset + first-page load: on mount and whenever the filter context
  // (category/limit, via fetchPage's identity) changes.
  const reset = useCallback(() => {
    const gen = ++genRef.current;
    cursorRef.current = null;
    seenIdsRef.current = new Set();
    setArticles([]);
    setHasMore(true);
    setError(null);
    setIsLoading(true);
    setIsLoadingMore(false);
    fetchPage(gen, { append: false });
  }, [fetchPage]);

  useEffect(() => {
    reset();
    return () => {
      // Invalidate this generation's request on unmount / context change.
      if (abortRef.current) abortRef.current.abort();
    };
  }, [reset]);

  const loadMore = useCallback(() => {
    if (loadingRef.current || !hasMore || !cursorRef.current) return;
    setIsLoadingMore(true);
    fetchPage(genRef.current, { append: true });
  }, [fetchPage, hasMore]);

  return { articles, isLoading, isLoadingMore, error, hasMore, loadMore, retry: reset };
}
