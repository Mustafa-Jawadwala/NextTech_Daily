import { useEffect, useState } from "react";
import { mapApiArticle } from "../lib/mapApiArticle";

/**
 * Fetches a single article by id from /api/news/:id (backed by
 * articleRepository.findArticleById — a direct MongoDB lookup), instead
 * of searching whatever page of /api/news's recent-articles list the
 * app happens to already have loaded. A related-article link, a
 * bookmark, or a shared link to a story that's since aged out of the
 * top of the feed would otherwise incorrectly show "not found" even
 * though the article still exists — this fixes that.
 *
 * Returns:
 *  - article: the mapped article, or null while loading/not found/errored
 *  - isLoading: true while the request is in flight
 *  - notFound: true only on a real 404 (article genuinely doesn't exist)
 *  - error: set on a network/server failure — distinct from notFound so
 *    the UI can tell "this story doesn't exist" apart from "something
 *    went wrong, try again"
 */
export function useArticle(id) {
  const [article, setArticle] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!id) {
      setIsLoading(false);
      setNotFound(true);
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setNotFound(false);
    setError(null);
    setArticle(null);

    async function load() {
      try {
        const res = await fetch(`/api/news/${encodeURIComponent(id)}`);

        if (res.status === 404) {
          if (!cancelled) setNotFound(true);
          return;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);

        const data = await res.json();
        if (cancelled) return;

        if (!data.result) {
          setNotFound(true);
          return;
        }

        setArticle(mapApiArticle(data.result));
      } catch (err) {
        if (!cancelled) setError(err.message);
        console.warn("[NextTech Daily] Article fetch failed:", err);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [id]);

  return { article, isLoading, notFound, error };
}
