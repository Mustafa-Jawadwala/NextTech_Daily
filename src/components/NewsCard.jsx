import { Link } from "react-router-dom";
import Icon from "./Icon";
import TrustBadge from "./TrustBadge";
import { NewsData, SENTIMENT_ICON } from "../data/newsData";
import { timeAgo, shareArticle } from "../lib/utils";
import { useBookmarks } from "../context/BookmarksContext";
import { useAuth } from "../context/AuthContext";
import { useAccountPrompt } from "../context/AccountPromptContext";
import { useToast } from "../context/ToastContext";

export default function NewsCard({ article, compact = false }) {
  const { has, toggle } = useBookmarks();
  const { user } = useAuth();
  const { openAccountPrompt } = useAccountPrompt();
  const { showToast } = useToast();
  const isBookmarked = has(article.id);
  // article.id is normally a clean provider id, but the backend falls back
  // to the raw article URL when a provider omits one (see
  // providers/newsData.js normalize()) — encode it so that fallback case
  // can't break /news/:id route matching (a raw URL contains "/", "?", "&").
  const detailsPath = `/news/${encodeURIComponent(article.id)}`;

  // Bookmarking is account-required. Signed in -> persist the toggle to the
  // user's Supabase bookmarks. Logged out -> open the account prompt; the
  // article stays readable, nothing is persisted, no redirect happens.
  const handleBookmark = () => {
    if (!user) {
      openAccountPrompt();
      return;
    }
    // Message reflects the action being taken from the current state.
    showToast(isBookmarked ? "Removed from saved" : "Saved to your library", "success");
    toggle(article.id);
  };

  const handleShare = (e) => {
    // Keep the click on the button — never trigger the card's title/media link
    // or reload the page.
    e.preventDefault();
    e.stopPropagation();
    shareArticle(article, showToast);
  };

  return (
    <article className={`news-card ${compact ? "news-card--compact" : ""}`} data-article-id={article.id}>
      <div className="news-card__media">
        <Link to={detailsPath} className="news-card__media-link" aria-label={article.title}>
          <img src={article.cover} alt={article.title} loading="lazy" />
        </Link>
        <div className="news-card__media-top">
          <span className="badge-category">
            <Icon name={NewsData.categoryIcon(article.category)} />
            {NewsData.categoryLabel(article.category)}
          </span>
          <button
            className={`news-card__bookmark ${isBookmarked ? "is-active" : ""}`}
            aria-label="Bookmark this article"
            aria-pressed={isBookmarked}
            onClick={handleBookmark}
          >
            <Icon name="bookmark" />
          </button>
        </div>
      </div>

      <div className="news-card__body">
        <div className="news-card__meta">
          <span>{article.source}</span>
          <span className="dot" />
          <span>{NewsData.countryLabel(article.country)}</span>
          <span className="dot" />
          <time dateTime={article.publishedAt}>{timeAgo(article.publishedAt)}</time>
        </div>

        <h3 className="news-card__title">
          <Link to={detailsPath} className="news-card__title-link">{article.title}</Link>
        </h3>

        <div className="news-card__ai-summary">
          <span className="ai-label"><Icon name="sparkles" /> AI Summary</span>
          <p>{article.aiSummary}</p>
        </div>

        <div className="news-card__badges">
          <span className="badge-sentiment" data-sentiment={article.sentiment}>
            <Icon name={SENTIMENT_ICON[article.sentiment]} />
            {article.sentiment[0].toUpperCase() + article.sentiment.slice(1)}
          </span>
          <TrustBadge trust={article.trust} compact />
        </div>

        <div className="news-card__footer">
          <Link to={detailsPath} className="btn btn-ghost btn-sm">
            Read More <Icon name="arrow-right" />
          </Link>
          <Link to={`${detailsPath}?mode=simple`} className="btn btn-cyan btn-sm">
            <Icon name="lightbulb" /> Explain Simply
          </Link>
          <button className="btn-icon" aria-label="Share this article" onClick={handleShare}>
            <Icon name="share-2" />
          </button>
        </div>
      </div>
    </article>
  );
}
