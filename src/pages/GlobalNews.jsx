import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import AppLayout from "../components/AppLayout";
import CountryTabs from "../components/CountryTabs";
import NewsCard from "../components/NewsCard";
import { useNewsFeed } from "../hooks/useNewsFeed";

const CHAT_INTRO = [
  { from: "ai", text: "Looking for coverage from a specific country? Filter the tabs above, or ask me directly." },
];

export default function GlobalNews() {
  const [searchParams] = useSearchParams();
  const { articles } = useNewsFeed();
  const [activeCountry, setActiveCountry] = useState(searchParams.get("country") || "all");

  const filtered = useMemo(() => {
    const sorted = [...articles].sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt));
    return activeCountry === "all" ? sorted : sorted.filter((a) => a.country === activeCountry);
  }, [articles, activeCountry]);

  return (
    <AppLayout title="Global News" subtitle="Every source, every region" chatIntro={CHAT_INTRO}>
      <div className="dashboard-content page-enter">
        <CountryTabs active={activeCountry} onChange={setActiveCountry} />

        <div className="dashboard-feed__grid feed-grid--wide" style={{ marginTop: "var(--space-6)" }}>
          {filtered.map((article) => (
            <NewsCard article={article} key={article.id} />
          ))}
        </div>

        {filtered.length === 0 && (
          <p style={{ color: "var(--text-muted)", fontSize: "var(--fs-sm)" }}>
            No stories from this country yet.
          </p>
        )}
      </div>
    </AppLayout>
  );
}
