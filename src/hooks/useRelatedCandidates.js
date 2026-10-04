import { useEffect, useState } from "react";
import { mapApiArticle } from "../lib/mapApiArticle";

/**
 * Candidate pool for "Related stories" on the detail page.
 *
 * Why this exists: useNewsFeed only returns the newest 50 stories across ALL
 * categories, so an article outside that window (a bookmark, a shared link,
 * an older story) — or one in a thin category — often had no same-topic
 * peers in the pool and ended up with zero related stories. This asks the
 * EXISTING paged endpoint (/api/news?category=…&limit=…) for that article's
 * own category. No backend change; if the request fails the page simply
 * falls back to the feed pool it already had.
 *
 * Keyed by category, so moving between same-category stories doesn't refetch.
 */
export function useRelatedCandidates(category, limit = 100) {
  const [state, setState] = useState({ category: null, articles: [] });

  useEffect(() => {
    if (!category) return;
    let cancelled = false;

    async function load() {
      try {
        const res = await fetch(`/api/news?category=${encodeURIComponent(category)}&limit=${limit}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (cancelled) return;
        setState({ category, articles: Array.isArray(data.results) ? data.results.map(mapApiArticle) : [] });
      } catch (err) {
        if (!cancelled) setState({ category, articles: [] });
        console.warn("[NextTech Daily] Related-stories candidate fetch failed:", err);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [category, limit]);

  // Never serve a previous category's pool while the new one loads.
  return state.category === category ? state.articles : [];
}