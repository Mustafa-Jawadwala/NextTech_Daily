import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import AppLayout from "../components/AppLayout";
import CategoryTabs from "../components/CategoryTabs";
import NewsCard from "../components/NewsCard";
import StockTicker from "../components/StockTicker";
import Icon from "../components/Icon";
import { NewsData } from "../data/newsData";
import { timeAgo } from "../lib/utils";
import { useNewsFeed } from "../hooks/useNewsFeed";

const CHAT_INTRO = [
  { from: "ai", text: "Hi Alex — want a quick recap of today's top AI and tech stories?" },
  { from: "user", text: "Yes, keep it short." },
  {
    from: "ai",
    text: "Sure — a new AI oversight framework was proposed, a startup shipped a small but powerful on-device model, and a major cloud provider disclosed a credential breach. Want details on any of these?",
  },
];

export default function Dashboard() {
  const [activeCategory, setActiveCategory] = useState("all");
  const { articles } = useNewsFeed();

  const sortedFeed = useMemo(() => {
    const sorted = [...articles].sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt));
    return activeCategory === "all" ? sorted : sorted.filter((a) => a.category === activeCategory);
  }, [articles, activeCategory]);

  const trending = useMemo(() => articles.filter((a) => a.trending).slice(0, 5), [articles]);

  return (
    <AppLayout title="Home" subtitle="Your personalized feed" chatIntro={CHAT_INTRO}>
      <StockTicker />

      <div className="dashboard-content page-enter">
        <CategoryTabs active={activeCategory} onChange={setActiveCategory} />

        <div className="dashboard-layout">
          <div className="dashboard-feed">
            <div className="dashboard-feed__grid">
              {sortedFeed.map((article) => (
                <NewsCard article={article} key={article.id} />
              ))}
            </div>
            {sortedFeed.length === 0 && (
              <p style={{ color: "var(--text-muted)", fontSize: "var(--fs-sm)" }}>
                No stories in this category yet.
              </p>
            )}
          </div>

          <aside className="rail">
            <div className="rail-card glass-panel digest-teaser">
              <h3><Icon name="mail" /> Daily AI Digest</h3>
              <p>Your personalized 7-story morning briefing is ready.</p>
              <Link to="/digest" className="btn btn-cyan btn-sm btn-block">Read today's digest</Link>
            </div>

            <div className="rail-card glass-panel">
              <h3><Icon name="flame" /> Trending Topics</h3>
              <div className="trending-list">
                {trending.map((a, i) => (
                  <Link to={`/news/${a.id}`} className="trending-item" key={a.id}>
                    <span className="rank">{String(i + 1).padStart(2, "0")}</span>
                    <div className="info">
                      <b>{a.title}</b>
                      <span>{NewsData.categoryLabel(a.category)} · {timeAgo(a.publishedAt)}</span>
                    </div>
                  </Link>
                ))}
              </div>
            </div>

            <div className="rail-card glass-panel ask-ai-card">
              <h3><Icon name="bot" /> Ask AI</h3>
              <p>Have a question about today's news? Ask NewsMind AI directly.</p>
              <Link to="/ai-assistant" className="btn btn-ghost btn-sm btn-block">Open AI Assistant</Link>
            </div>
          </aside>
        </div>
      </div>
    </AppLayout>
  );
}
