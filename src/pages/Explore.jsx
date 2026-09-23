import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import AppLayout from "../components/AppLayout";
import StoryFeed from "../components/StoryFeed";
import Icon from "../components/Icon";
import { useNewsFeed } from "../hooks/useNewsFeed";
import { useNewsSearch } from "../hooks/useNewsSearch";
import { getTopicsInFocus, getTopSources } from "../lib/utils";
import { NewsData } from "../data/newsData";
import { CATEGORIES } from "../data/mockData";

const CHAT_INTRO = [
  {
    from: "ai",
    text: "Hi — I'm the NextTech Daily assistant. Ask me about any story you find here and I'll answer from the article's own reporting.",
  },
];

const LATEST_COUNT = 6;

export default function Explore() {
  const [searchParams, setSearchParams] = useSearchParams();
  const q = searchParams.get("q") || "";
  const category = searchParams.get("category") || "";
  const source = searchParams.get("source") || "";

  // The visible search box mirrors the committed ?q= param. Typing updates only
  // local state; a request fires once on submit (no per-keystroke fetching).
  const [term, setTerm] = useState(q);
  useEffect(() => setTerm(q), [q]);

  const { results, isLoading, error, active } = useNewsSearch({ q, category, source });

  // Discovery-hub data comes from the standard feed (loaded once). Only shown
  // when no search is active, so the hub never fights the results view.
  const { articles: feed } = useNewsFeed();
  const topics = useMemo(() => getTopicsInFocus(feed, 8), [feed]);
  const sources = useMemo(() => getTopSources(feed, 8), [feed]);
  const latest = useMemo(() => feed.slice(0, LATEST_COUNT), [feed]);

  const submitSearch = (e) => {
    e.preventDefault();
    const next = term.trim();
    const params = {};
    if (next) params.q = next;
    // A free-text search starts a fresh query — it doesn't compound with a
    // category/source chip the user was previously browsing.
    setSearchParams(params);
  };

  const setFilter = (key, value) => setSearchParams({ [key]: value });
  const clearSearch = () => {
    setTerm("");
    setSearchParams({});
  };

  const resultsHeading = () => {
    if (q) return <>Results for <span className="explore__term">“{q}”</span></>;
    if (category) return <>Stories in {NewsData.categoryLabel(category)}</>;
    if (source) return <>From {source}</>;
    return "Results";
  };

  return (
    <AppLayout title="Explore" subtitle="Search and discover" chatIntro={CHAT_INTRO}>
      <div className="explore page-enter">
        <form className="explore__search" role="search" onSubmit={submitSearch}>
          <Icon name="search" />
          <input
            type="text"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder="Search stories, topics, or sources…"
            aria-label="Search stories, topics, or sources"
            autoFocus
          />
          {(term || active) && (
            <button type="button" className="explore__search-clear" onClick={clearSearch} aria-label="Clear search">
              <Icon name="x" />
            </button>
          )}
          <button type="submit" className="btn btn-primary explore__search-submit">Search</button>
        </form>

        {active ? (
          <section className="explore__results" aria-label="Search results">
            <div className="section-header">
              <h2 className="section-header__title">{resultsHeading()}</h2>
              {!isLoading && !error && (
                <span className="explore__count">
                  {results.length} {results.length === 1 ? "story" : "stories"}
                </span>
              )}
            </div>

            {isLoading ? (
              <div className="state-loading-inline">
                <div className="state-loading__bar" />
                <p>Searching…</p>
              </div>
            ) : error ? (
              <div className="explore__empty">
                <Icon name="triangle-alert" />
                <h3>Search is unavailable right now</h3>
                <p>Something went wrong reaching the newsroom. Please try again in a moment.</p>
              </div>
            ) : results.length > 0 ? (
              <StoryFeed articles={results} featured />
            ) : (
              <div className="explore__empty">
                <Icon name="search-x" />
                <h3>No stories found</h3>
                <p>Try a broader topic, company, or source.</p>
              </div>
            )}
          </section>
        ) : (
          <div className="explore__hub">
            {topics.length >= 2 && (
              <section className="explore__block" aria-label="Topics in focus">
                <div className="section-header">
                  <h2 className="section-header__title"><Icon name="hash" /> Topics in Focus</h2>
                </div>
                <div className="explore__chips">
                  {topics.map((t) => (
                    <button
                      key={t.category}
                      type="button"
                      className="explore__chip"
                      onClick={() => setFilter("category", t.category)}
                    >
                      <Icon name={NewsData.categoryIcon(t.category)} />
                      {NewsData.categoryLabel(t.category)}
                      <span className="explore__chip-count">{t.count}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            <section className="explore__block" aria-label="Browse categories">
              <div className="section-header">
                <h2 className="section-header__title"><Icon name="shapes" /> Categories</h2>
              </div>
              <div className="explore__cat-grid">
                {CATEGORIES.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className="explore__cat"
                    onClick={() => setFilter("category", c.id)}
                  >
                    <Icon name={c.icon} />
                    <span>{c.label}</span>
                  </button>
                ))}
              </div>
            </section>

            {sources.length > 0 && (
              <section className="explore__block" aria-label="Top sources">
                <div className="section-header">
                  <h2 className="section-header__title"><Icon name="newspaper" /> Top Sources</h2>
                </div>
                <div className="explore__chips">
                  {sources.map((s) => (
                    <button
                      key={s.source}
                      type="button"
                      className="explore__chip"
                      onClick={() => setFilter("source", s.source)}
                    >
                      {s.source}
                      <span className="explore__chip-count">{s.count}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {latest.length > 0 && (
              <section className="explore__block" aria-label="Latest coverage">
                <div className="section-header">
                  <h2 className="section-header__title">Latest Coverage</h2>
                  <Link to="/news" className="section-header__action">All stories →</Link>
                </div>
                <StoryFeed articles={latest} featured />
              </section>
            )}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
