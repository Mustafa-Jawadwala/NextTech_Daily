import { useMemo } from "react";
import { Link } from "react-router-dom";
import AppLayout from "../components/AppLayout";
import { NewsData } from "../data/newsData";
import { timeAgo } from "../lib/utils";
import { useNewsFeed } from "../hooks/useNewsFeed";

const CHAT_INTRO = [{ from: "ai", text: "This digest updates daily — ask me to go deeper on any of today's stories." }];

const TODAY = new Date().toLocaleDateString("en-US", {
  weekday: "long",
  month: "long",
  day: "numeric",
});

/** Picks up to 7 stories, favoring trending ones, spread across categories rather than repeating one topic. */
function buildDigest(articles) {
  const sorted = [...articles].sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt));
  const seenCategories = new Set();
  const picks = [];

  for (const pool of [sorted.filter((a) => a.trending), sorted]) {
    for (const article of pool) {
      if (picks.length >= 7) break;
      if (picks.some((p) => p.id === article.id)) continue;
      if (seenCategories.has(article.category) && picks.length < 4) continue;
      picks.push(article);
      seenCategories.add(article.category);
    }
  }

  return picks.slice(0, 7);
}

export default function Digest() {
  const { articles } = useNewsFeed();
  const digest = useMemo(() => buildDigest(articles), [articles]);

  return (
    <AppLayout title="Daily Digest" subtitle={TODAY} chatIntro={CHAT_INTRO}>
      <div className="digest-content page-enter">
        <div className="digest-header">
          <span className="eyebrow">Your morning briefing</span>
          <h1>{digest.length} stories worth knowing today</h1>
          <p>Picked and summarized across the categories you follow.</p>
        </div>

        <div className="digest-list">
          {digest.map((article, i) => (
            <div className="digest-item" key={article.id}>
              <span className="digest-item__index">{String(i + 1).padStart(2, "0")}</span>
              <div className="digest-item__body">
                <div className="digest-item__meta">
                  <span>{NewsData.categoryLabel(article.category)}</span>
                  <span>·</span>
                  <span>{article.source}</span>
                  <span>·</span>
                  <span>{timeAgo(article.publishedAt)}</span>
                </div>
                <h3><Link to={`/news/${article.id}`}>{article.title}</Link></h3>
                <p>{article.aiSummary}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </AppLayout>
  );
}
