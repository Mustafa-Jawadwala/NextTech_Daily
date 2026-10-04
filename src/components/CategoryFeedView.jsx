import { useMemo } from "react";
import AppLayout from "./AppLayout";
import NewsCard from "./NewsCard";
import Icon from "./Icon";
import { usePaginatedNews } from "../hooks/usePaginatedNews";
import { useCategoryCounts } from "../hooks/useCategoryCounts";
import { onlyCategories, totalFor } from "../lib/categoryFeed";

/**
 * A dedicated, category-first news feed: header → cards → Load more. No hero,
 * no editorial sections, no other categories above it. Shared by the single
 * category pages (/categories/:id) and the Tech & AI feed (/news), which are
 * the same thing with a different list of stored category ids.
 *
 * `categories` is the list of stored category ids this feed may contain. The
 * server filters by them (exact match / $in) and the client guard in
 * onlyCategories() re-asserts it, so no other category can render here.
 */
export default function CategoryFeedView({ categories, eyebrow, title, subtitle, layoutTitle, layoutSubtitle, chatIntro }) {
  const key = categories.join(",");
  const { articles, isLoading, isLoadingMore, error, hasMore, loadMore, retry } = usePaginatedNews({
    category: key,
    limit: 24,
  });
  const { counts, isLoading: countsLoading, error: countsError } = useCategoryCounts();

  const visible = useMemo(() => onlyCategories(articles, categories), [articles, categories]);
  const total = totalFor(counts, categories, !countsLoading && !countsError);

  return (
    <AppLayout title={layoutTitle || title} subtitle={layoutSubtitle || subtitle} chatIntro={chatIntro}>
      <div className="dashboard-content page-enter">
        <header className="masthead">
          <div>
            <span className="eyebrow">{eyebrow}</span>
            <h1 className="font-display" style={{ marginTop: "var(--space-2)" }}>{title}</h1>
            <p style={{ color: "var(--text-secondary)", marginTop: "var(--space-2)" }}>{subtitle}</p>
          </div>
          {total !== null && (
            <span className="masthead__date">
              {total} {total === 1 ? "story" : "stories"}
            </span>
          )}
        </header>

        {error && visible.length === 0 ? (
          <div className="state-error">
            <h2 className="state-error__title">Couldn't load these stories</h2>
            <p>Something went wrong reaching the newsroom.</p>
            <button type="button" className="btn btn-primary" onClick={retry}>Try again</button>
          </div>
        ) : isLoading && visible.length === 0 ? (
          <div className="state-loading-inline">
            <div className="state-loading__bar" />
            <p>Fetching stories…</p>
          </div>
        ) : visible.length === 0 ? (
          <p className="dashboard-feed__empty">No stories in this category right now.</p>
        ) : (
          <>
            <div className="dashboard-feed__grid feed-grid--wide">
              {visible.map((article) => (
                <NewsCard article={article} key={article.id} />
              ))}
            </div>
            <div className="load-more">
              {hasMore ? (
                <button type="button" className="btn btn-primary load-more__btn" onClick={loadMore} disabled={isLoadingMore}>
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
                <p className="load-more__end">
                  You're all caught up · {visible.length} {visible.length === 1 ? "story" : "stories"} loaded
                </p>
              )}
            </div>
          </>
        )}
      </div>
    </AppLayout>
  );
}
