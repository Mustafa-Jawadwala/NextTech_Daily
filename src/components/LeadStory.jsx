import { Link } from "react-router-dom";
import Icon from "./Icon";
import TrustBadge from "./TrustBadge";
import { NewsData } from "../data/newsData";
import { timeAgo } from "../lib/utils";

/**
 * The homepage Lead Story — the large editorial treatment at the top of the
 * feed. Reuses the Phase 1 `.lead-story*` editorial classes (see
 * base/layout.css): large 16:9 cover, mono source/country/time meta, a big
 * Newsreader headline, and a summary lede. Selection is deterministic and
 * lives in lib/utils.js (selectLeadStory) — this component only renders
 * whatever real article it is handed, and renders nothing on null so the
 * caller can show an empty state instead.
 */
export default function LeadStory({ article }) {
  if (!article) return null;

  // Encode the id: the backend falls back to the raw URL as an id when a
  // provider omits one, and a raw URL contains "/" / "?" / "&" that would
  // otherwise break /news/:id route matching (same rule as NewsCard).
  const detailsPath = `/news/${encodeURIComponent(article.id)}`;

  return (
    <article className="lead-story">
      <div className="lead-story__media">
        <Link to={detailsPath} aria-label={article.title}>
          <img src={article.cover} alt={article.title} fetchPriority="high" />
        </Link>
      </div>

      <div className="lead-story__body">
        <div className="lead-story__byline">
          <span className="badge-category badge-category--static">
            <Icon name={NewsData.categoryIcon(article.category)} />
            {NewsData.categoryLabel(article.category)}
          </span>
          <span className="dot" />
          <TrustBadge trust={article.trust} />
        </div>

        <div className="lead-story__meta">
          <span>{article.source}</span>
          <span className="dot" />
          <span>{NewsData.countryLabel(article.country)}</span>
          <span className="dot" />
          <time dateTime={article.publishedAt}>{timeAgo(article.publishedAt)}</time>
        </div>

        <h2 className="lead-story__title">
          <Link to={detailsPath}>{article.title}</Link>
        </h2>

        <p className="lead-story__deck">{article.aiSummary}</p>

        <div className="lead-story__actions">
          <Link to={detailsPath} className="btn btn-primary">
            Read story <Icon name="arrow-right" />
          </Link>
          <Link to={`${detailsPath}?mode=simple`} className="btn btn-ghost">
            <Icon name="lightbulb" /> Explain simply
          </Link>
        </div>
      </div>
    </article>
  );
}
