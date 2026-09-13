import { useEffect, useState } from "react";
import { mapApiArticle } from "../lib/mapApiArticle";

/**
 * Fetches live news from the backend (/api/news). Each article has
 * already been through the backend's provider-agnostic enrichment
 * pipeline — Gemini categorizes/summarizes/simplifies/scores sentiment
 * and gives an AI fact-check opinion, cross-checked against Google
 * Fact Check Tools when a match exists — so aiSummary, aiSimple,
 * category, sentiment, and trust below are real, not placeholders.
 *
 * The feed is backend-only: it starts empty and is populated solely from
 * `/api/news`. There is no mock-data fallback — if the backend is
 * unavailable or returns nothing, `articles` stays empty and `error`
 * describes why, so callers can render an appropriate empty/error state
 * instead of silently showing placeholder stories.
 */
export function useNewsFeed() {
  const [articles, setArticles] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const res = await fetch("/api/news");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (cancelled) return;

        if (!data.results) {
          setError("No news received from API");
          setArticles([]);
          return;
        }

        setArticles(data.results.map(mapApiArticle));
      } catch (err) {
        if (!cancelled) {
          setError(err.message);
          setArticles([]);
        }
        console.warn("[NextTech Daily] Live news fetch failed:", err);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, []);

  return { articles, isLoading, error };
}
