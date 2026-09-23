import { Link } from "react-router-dom";
import Icon from "./Icon";
import { NewsData } from "../data/newsData";
import { timeAgo } from "../lib/utils";

/**
 * The three homepage "rail" cards — extracted from Dashboard.jsx so the
 * desktop sidebar (<aside className="rail">) and the mobile/tablet
 * compact drawer (MobileFeaturePanel) render the exact same markup and
 * logic instead of two copies that could drift out of sync.
 */

export function DigestTeaserCard() {
  return (
    <div className="rail-card glass-panel digest-teaser">
      <h3><Icon name="mail" /> Daily AI Digest</h3>
      <p>Your personalized 7-story morning briefing is ready.</p>
      <Link to="/digest" className="btn btn-cyan btn-sm btn-block">Read today's digest</Link>
    </div>
  );
}

export function TrendingTopicsCard({ trending }) {
  return (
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
  );
}

export function AskAiTeaserCard() {
  return (
    <div className="rail-card ask-ai-card">
      <h3><Icon name="message-square-text" /> Need context?</h3>
      <p>Ask the newsroom AI about any story in today's feed — it answers from the reporting, with sources.</p>
      <Link to="/ai-assistant" className="btn btn-ghost btn-sm btn-block">Ask the newsroom AI</Link>
    </div>
  );
}
