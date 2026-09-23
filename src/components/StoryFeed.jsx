import StoryCard from "./StoryCard";

/**
 * The editorial news feed used by the Dashboard's "What's Happening Now" and
 * the Explore page.
 *
 * By default it renders a flat, uniform grid of equal-weight news cards — no
 * card is enlarged and none spans extra columns. This is the Dashboard's mode:
 * the page already has ONE featured horizontal story (the Lead Story at the
 * top), so the feed below it must read as plain cards, not a second lead.
 *
 * `featured` opts into the stronger hierarchy — a full-width horizontal primary
 * card (outside the grid, so it never distorts the auto-fill track count) above
 * the secondary grid. Explore uses this; the Dashboard deliberately does not.
 */
export default function StoryFeed({ articles = [], featured = false }) {
  if (!Array.isArray(articles) || articles.length === 0) return null;

  // Default: a single uniform grid. Every story is the same StoryCard with the
  // same visual weight — the only editorial variation is an optional one-line
  // deck on the first couple of cards (content density, not size).
  if (!featured) {
    return (
      <div className="story-grid">
        {articles.map((article, i) => (
          <StoryCard article={article} variant="default" showDeck={i < 2} key={article.id} />
        ))}
      </div>
    );
  }

  const [primary, ...rest] = articles;

  return (
    <div className="story-feed">
      <StoryCard article={primary} variant="primary" showDeck />
      {rest.length > 0 && (
        <div className="story-grid">
          {rest.map((article, i) => (
            <StoryCard article={article} variant="default" showDeck={i < 2} key={article.id} />
          ))}
        </div>
      )}
    </div>
  );
}
