import { Link } from "react-router-dom";
import Icon from "./Icon";
import TrustBadge from "./TrustBadge";
import { NewsData } from "../data/newsData";
import { timeAgo, shareArticle } from "../lib/utils";
import { useBookmarks } from "../context/BookmarksContext";
import { useAuth } from "../context/AuthContext";
import { useAccountPrompt } from "../context/AccountPromptContext";
import { useToast } from "../context/ToastContext";

/**
 * The editorial news card used by the Dashboard's "What's Happening Now" grid
 * (and reused by Explore). Replaces the horizontal wire row with a real card:
 * cover image, source · time · category meta, a serif headline, an optional
 * one-line deck, and a subtle action strip.
 *
 * Navigation uses the stretched-link pattern: a single <Link> around the
 * headline whose ::after overlay covers the whole card, so clicking the image,
 * the headline, or anywhere on the card body opens the article — no hunting for
 * a tiny "Read more". The action controls (bookmark / share / explain) are
 * raised above that overlay (z-index in story-card.css) and stop propagation,
 * so each performs only its own action and never navigates.
 *
 * `variant="primary"` renders the larger lead card of the grid; the default
 * variant is a compact secondary card. `showDeck` controls the one-line deck
 * independently so the caller can vary density across the grid.
 */
export default function StoryCard({ article, variant = "default", showDeck = false }) {
  const { has, toggle } = useBookmarks();
  const { user } = useAuth();
  const { openAccountPrompt } = useAccountPrompt();
  const { showToast } = useToast();

  if (!article) return null;

  const isBookmarked = has(article.id);
  // Encode the id — the backend can fall back to a raw URL as the id, which
  // contains "/" "?" "&" that would otherwise break /news/:id matching (same
  // rule NewsCard / WireStory / LeadStory use).
  const detailsPath = `/news/${encodeURIComponent(article.id)}`;
  const isPrimary = variant === "primary";
  const deck = showDeck ? article.aiSummary : null;

  const handleBookmark = (e) => {
    e.preventDefault();
    e.stopPropagation();
    // Signed in -> persist the toggle; logged out -> open the account prompt.
    if (!user) {
      openAccountPrompt();
      return;
    }
    showToast(isBookmarked ? "Removed from saved" : "Saved to your library", "success");
    toggle(article.id);
  };

  const handleShare = (e) => {
    e.preventDefault();
    e.stopPropagation();
    shareArticle(article, showToast);
  };

  return (
    <article className={`story-card ${isPrimary ? "story-card--primary" : ""}`} data-article-id={article.id}>
      <div className="story-card__media">
        <img src={article.cover} alt="" loading={isPrimary ? "eager" : "lazy"} />
        <span className="story-card__cat badge-category">
          <Icon name={NewsData.categoryIcon(article.category)} />
          {NewsData.categoryLabel(article.category)}
        </span>
      </div>

      <div className="story-card__body">
        <div className="story-card__meta">
          <span>{article.source}</span>
          <span className="dot" />
          <time dateTime={article.publishedAt}>{timeAgo(article.publishedAt)}</time>
        </div>

        <h3 className="story-card__title">
          <Link to={detailsPath} className="story-card__title-link">{article.title}</Link>
        </h3>

        {deck && <p className="story-card__deck">{article.aiSummary}</p>}

        <div className="story-card__footer">
          <TrustBadge trust={article.trust} compact />
          <div className="story-card__actions">
            <Link
              to={`${detailsPath}?mode=simple`}
              className="story-card__action story-card__action--text"
              aria-label="Explain this story simply"
            >
              <Icon name="lightbulb" /> Explain
            </Link>
            <button
              type="button"
              className="story-card__action"
              aria-label="Share this article"
              onClick={handleShare}
            >
              <Icon name="share-2" />
            </button>
            <button
              type="button"
              className={`story-card__action ${isBookmarked ? "is-active" : ""}`}
              aria-label="Bookmark this article"
              aria-pressed={isBookmarked}
              onClick={handleBookmark}
            >
              <Icon name="bookmark" />
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
