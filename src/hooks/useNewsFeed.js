import { useEffect, useState } from "react";
import { ARTICLES } from "../data/mockData";

function mapApiArticle(item, index) {
  return {
    id: item.article_id || item.link || `api-${index}`,
    title: item.title || "Untitled News",
    category: item.category || "world",
    country: item.country?.[0]?.toUpperCase() || "US",
    source: item.source_name || "Unknown Source",
    publishedAt: item.pubDate || new Date().toISOString(),
    cover: item.image_url || "https://images.unsplash.com/photo-1504711434969-e33886168f5c",
    sentiment: item.sentiment || "neutral",
    aiSummary: item.summary || item.description || "AI summary is not available.",
    aiSimple: item.simpleExplanation || item.description || "Simple explanation is not available.",
    trust: item.trust || null,
    trending: false,
    isLive: true,
  };
}

/**
 * Fetches live news from the backend (/api/news, proxying newsdata.io).
 * Each article has already been through the backend's enrichment pipeline
 * — Gemini categorizes/summarizes/simplifies/scores sentiment and gives an
 * AI fact-check opinion, cross-checked against Google Fact Check Tools
 * when a match exists — so aiSummary, aiSimple, category, sentiment, and
 * trust below are real, not placeholders. Live results are merged with
 * the curated mock dataset by id, adding to rather than replacing it.
 */
export function useNewsFeed() {
  const [articles, setArticles] = useState(ARTICLES);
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
          return;
        }

        const liveArticles = data.results.map(mapApiArticle);
        setArticles((prev) => {
          const existingIds = new Set(prev.map((a) => a.id));
          const fresh = liveArticles.filter((a) => !existingIds.has(a.id));
          return [...fresh, ...prev];
        });
      } catch (err) {
        if (!cancelled) setError(err.message);
        console.warn("[NewsMind] Live news fetch failed:", err);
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
