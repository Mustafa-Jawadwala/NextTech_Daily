import { Link } from "react-router-dom";
import { NewsData } from "../data/newsData";
import { timeAgo } from "../lib/utils";

/**
 * "What Else Is Worth Reading" — an editorial discovery grid, NOT another wall
 * of identical cards. It builds a deliberate hierarchy from a handful of real
 * articles:
 *
 *   primary   — one lead discovery story: medium image, category, headline, deck
 *   secondary — two stories with a smaller image + headline
 *   compact   — the remainder as text-only rows (headline + meta)
 *
 * The caller hands it an already-sliced, already-deduplicated set (see
 * selectFrontPage in lib/utils.js); this component only lays it out. It renders
 * nothing when handed too few stories to justify the section, so a thin feed
 * simplifies away instead of showing a hollow grid.
 */
const MIN_STORIES = 3;

function href(article) {
  return `/news/${encodeURIComponent(article.id)}`;
}

export default function DiscoveryGrid({ articles = [] }) {
  if (!Array.isArray(articles) || articles.length < MIN_STORIES) return null;

  const [primary, ...rest] = articles;
  const secondary = rest.slice(0, 2);
  const compact = rest.slice(2);

  return (
    <div className="discovery">
      <Link to={href(primary)} className="discovery__primary">
        <div className="discovery__primary-media">
          <img src={primary.cover} alt="" loading="lazy" />
        </div>
        <div className="discovery__primary-body">
          <span className="discovery__cat">{NewsData.categoryLabel(primary.category)}</span>
          <h3 className="discovery__primary-title">{primary.title}</h3>
          <p className="discovery__primary-deck">{primary.aiSummary}</p>
          <span className="discovery__meta">
            {primary.source} · {timeAgo(primary.publishedAt)}
          </span>
        </div>
      </Link>

      {secondary.length > 0 && (
        <div className="discovery__secondary">
          {secondary.map((a) => (
            <Link to={href(a)} className="discovery__card" key={a.id}>
              <div className="discovery__card-media">
                <img src={a.cover} alt="" loading="lazy" />
              </div>
              <span className="discovery__cat">{NewsData.categoryLabel(a.category)}</span>
              <h4 className="discovery__card-title">{a.title}</h4>
              <span className="discovery__meta">
                {a.source} · {timeAgo(a.publishedAt)}
              </span>
            </Link>
          ))}
        </div>
      )}

      {compact.length > 0 && (
        <ul className="discovery__compact">
          {compact.map((a) => (
            <li key={a.id}>
              <Link to={href(a)} className="discovery__compact-item">
                <h4 className="discovery__compact-title">{a.title}</h4>
                <span className="discovery__meta">
                  {a.source} · {timeAgo(a.publishedAt)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
