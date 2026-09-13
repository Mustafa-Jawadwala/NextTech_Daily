import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import AppLayout from "../components/AppLayout";
import CategoryTabs from "../components/CategoryTabs";
import NewsCard from "../components/NewsCard";
import StockTicker from "../components/StockTicker";
import MobileFeaturePanel from "../components/MobileFeaturePanel";
import { DigestTeaserCard, TrendingTopicsCard, AskAiTeaserCard } from "../components/HomeRailCards";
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
  const [searchParams] = useSearchParams();
  const [activeCategory, setActiveCategory] = useState(searchParams.get("category") || "all");
  const { articles } = useNewsFeed();

  const sortedFeed = useMemo(() => {
    const sorted = [...articles].sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt));
    return activeCategory === "all" ? sorted : sorted.filter((a) => a.category === activeCategory);
  }, [articles, activeCategory]);

  const trending = useMemo(() => articles.filter((a) => a.trending).slice(0, 5), [articles]);

  return (
    <AppLayout title="Alex Morgan" subtitle="Welcome back" chatIntro={CHAT_INTRO}>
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
            <DigestTeaserCard />
            <TrendingTopicsCard trending={trending} />
            <AskAiTeaserCard />
          </aside>
        </div>

        <MobileFeaturePanel trending={trending} />
      </div>
    </AppLayout>
  );
}
