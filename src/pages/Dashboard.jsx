import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import AppLayout from "../components/AppLayout";
import CategoryTabs from "../components/CategoryTabs";
import LeadStory from "../components/LeadStory";
import StoryFeed from "../components/StoryFeed";
import DiscoveryGrid from "../components/DiscoveryGrid";
import MarketPulse from "../components/MarketPulse";
import TopicsInFocus from "../components/TopicsInFocus";
import Icon from "../components/Icon";
import { AskAiTeaserCard } from "../components/HomeRailCards";
import { useNewsFeed } from "../hooks/useNewsFeed";
import { usePaginatedNews } from "../hooks/usePaginatedNews";
import { selectFrontPage } from "../lib/utils";

// A single neutral greeting for the docked chat widget. This intentionally
// REPLACES the old fabricated back-and-forth "recap" dialogue: no invented
// user turn, no made-up assistant answer describing stories that may not
// exist. The real, grounded assistant lives at /ai-assistant.
const CHAT_INTRO = [
  {
    from: "ai",
    text: "Hi — I'm the NextTech Daily assistant. Ask me about any story in today's feed and I'll answer from the article's own reporting.",
  },
];

// The wire ("What's happening now") carries the freshest stream; the discovery
// grid ("What else is worth reading") takes the next handful. Both slices come
// from one recency ordering in selectFrontPage, so they never overlap.
const WIRE_COUNT = 18;
const DISCOVERY_COUNT = 6;

// Today's date, formatted as an editorial dateline. This is a REAL date
// (the reader's current date) — the masthead's only "data" claim beyond the
// genuine feed itself; no invented metrics.
const TODAY = new Date().toLocaleDateString(undefined, {
  weekday: "long",
  month: "long",
  day: "numeric",
  year: "numeric",
});

export default function Dashboard() {
  const [searchParams] = useSearchParams();
  const [activeCategory, setActiveCategory] = useState(searchParams.get("category") || "all");
  // Editorial snapshot: a stable newest-N pool used to choose the lead hero and
  // the "what else" discovery grid, plus the rail's topics. These sections stay
  // constant as the reader switches category tabs, so they come from the whole
  // front page, not the filtered wire.
  const { articles, isLoading, error } = useNewsFeed();

  // The wire ("What's happening now") walks the WHOLE stored dataset one keyset
  // page at a time and Loads More on demand, re-fetching cleanly when the
  // category tab changes. Newest-first is guaranteed by the backend cursor.
  const {
    articles: pagedArticles,
    isLoading: wireLoading,
    isLoadingMore,
    hasMore,
    loadMore,
  } = usePaginatedNews({ category: activeCategory, limit: 24 });

  // Deterministic editorial hierarchy (see lib/utils.js selectFrontPage):
  // lead + discovery are cut from the recency-then-trust ordering of the
  // snapshot; the lead is removed before discovery so they never overlap.
  const { lead, discovery } = useMemo(
    () => selectFrontPage(articles, { wireCount: WIRE_COUNT, discoveryCount: DISCOVERY_COUNT }),
    [articles]
  );

  // Keep the three sections disjoint: the lead hero and the discovery grid are
  // excluded from the paginated wire so a story never renders twice.
  const excludeIds = useMemo(() => {
    const set = new Set(discovery.map((a) => a.id));
    if (lead) set.add(lead.id);
    return set;
  }, [lead, discovery]);

  const wireArticles = useMemo(
    () => pagedArticles.filter((a) => !excludeIds.has(a.id)),
    [pagedArticles, excludeIds]
  );

  const showDiscovery = discovery.length >= 3;

  const renderBody = () => {
    // The masthead and shell render immediately — we never block the whole
    // page on the feed. A dedicated empty/error state only shows once we have
    // definitely failed (or finished) with nothing to display.
    if (error && articles.length === 0) {
      return (
        <div className="state-error">
          <h2 className="state-error__title">Couldn't load the feed</h2>
          <p>Something went wrong reaching the newsroom. Please try again in a moment.</p>
        </div>
      );
    }

    if (!isLoading && articles.length === 0) {
      return (
        <div className="state-empty">
          <h2 className="state-empty__title">No stories yet</h2>
          <p>Fresh coverage will appear here as it's published.</p>
        </div>
      );
    }

    return (
      <>
        <header className="masthead">
          <span className="eyebrow">Today's Briefing</span>
          <time className="masthead__date" dateTime={new Date().toISOString().slice(0, 10)}>
            {TODAY}
          </time>
        </header>

        {lead && (
          <section className="lead-hero" aria-label="Lead story">
            <LeadStory article={lead} />
          </section>
        )}

        <div className="dashboard-layout">
          <div className="dashboard-feed">
            <section className="wire-section" aria-label="What's happening now">
              <div className="section-header">
                <h2 className="section-header__title">What's happening now</h2>
                <Link to="/news" className="section-header__action">All stories →</Link>
              </div>
              <CategoryTabs active={activeCategory} onChange={setActiveCategory} />

              {wireLoading && wireArticles.length === 0 ? (
                <div className="state-loading-inline">
                  <div className="state-loading__bar" />
                  <p>Fetching stories…</p>
                </div>
              ) : wireArticles.length > 0 ? (
                <>
                  <StoryFeed articles={wireArticles} />
                  <div className="load-more">
                    {hasMore ? (
                      <button
                        type="button"
                        className="btn btn-primary load-more__btn"
                        onClick={loadMore}
                        disabled={isLoadingMore}
                      >
                        {isLoadingMore ? (
                          <>
                            <Icon name="loader" /> Loading…
                          </>
                        ) : (
                          <>
                            Load more stories <Icon name="arrow-down" />
                          </>
                        )}
                      </button>
                    ) : (
                      <p className="load-more__end">You're all caught up</p>
                    )}
                  </div>
                </>
              ) : (
                <p className="dashboard-feed__empty">No more stories in this category right now.</p>
              )}
            </section>

            {showDiscovery && (
              <section className="discovery-section" aria-label="What else is worth reading">
                <div className="section-header">
                  <h2 className="section-header__title">What else is worth reading</h2>
                </div>
                <DiscoveryGrid articles={discovery} />
              </section>
            )}
          </div>

          <aside className="rail" aria-label="Market and discovery">
            <MarketPulse />
            <TopicsInFocus articles={articles} onSelect={setActiveCategory} />
            <AskAiTeaserCard />
          </aside>
        </div>
      </>
    );
  };

  return (
    <AppLayout title="Today" subtitle="The latest, distilled" chatIntro={CHAT_INTRO}>
      <div className="dashboard-content page-enter">{renderBody()}</div>
    </AppLayout>
  );
}
