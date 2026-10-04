import { Link } from "react-router-dom";
import { NewsData } from "../data/newsData";
import { timeAgo } from "../lib/utils";

/**
 * A single row in the "What's Happening Now" news wire — the chronological
 * stream on the Dashboard. Deliberately lean compared to <NewsCard>: source /
 * time / category metadata, a serif headline, an optional one-line deck, and a
 * thumbnail — the whole row is one navigation target. No bookmark / share /
 * sentiment / AI-summary controls; the wire is for scanning, and those actions
 * live on the article page where they have room to breathe.
 *
 * `showDeck` lets the caller keep the very top of the wire a little richer
 * (headline + deck) and let rows further down collapse to headline-only, so a
 * long wire stays dense without every row looking identical.
 */
export default function WireStory({ article, showDeck = false }) {
  if (!article) return null;

  // Encode the id — the backend can fall back to a raw URL as the id, which
  // contains "/" "?" "&" that would otherwise break /news/:id (same rule the
  // Lead Story and NewsCard use).
  const detailsPath = `/news/${encodeURIComponent(article.id)}`;
  const deck = showDeck ? article.aiSummary : null;

  return (
    <Link to={detailsPath} className="wire-story" aria-label={article.title}>
      <div className="wire-story__thumb">
        <img src={article.cover} alt="" loading="lazy" />
      </div>
      <div className="wire-story__body">
        <div className="wire-story__meta">
          <span>{article.source}</span>
          <span className="dot" />
          <time dateTime={article.publishedAt}>{timeAgo(article.publishedAt)}</time>
          <span className="dot" />
          <span className="wire-story__cat">{NewsData.categoryLabel(article.category)}</span>
        </div>
        <h3 className="wire-story__title">{article.title}</h3>
        {deck && <p className="wire-story__deck">{deck}</p>}
      </div>
    </Link>
  );
}
