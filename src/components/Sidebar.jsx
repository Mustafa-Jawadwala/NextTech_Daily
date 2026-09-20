import { useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import Icon from "./Icon";
import { TrendingTopicsCard } from "./HomeRailCards";
import { useNewsFeed } from "../hooks/useNewsFeed";
import { getTrendingArticles } from "../lib/utils";

const MAIN_LINKS = [
  { to: "/dashboard", label: "Home", icon: "home" },
  { to: "/news", label: "Global News", icon: "globe" },
  { to: "/categories", label: "Categories", icon: "shapes" },
  { to: "/countries", label: "Countries", icon: "map" },
  { to: "/bookmarks", label: "Bookmarks", icon: "bookmark" },
];

const AI_LINKS = [
  { to: "/ai-assistant", label: "AI Assistant", icon: "bot" },
  { to: "/digest", label: "Daily Digest", icon: "mail" },
];

export default function Sidebar({ isOpen, onClose }) {
  const location = useLocation();
  const [isTrendingOpen, setIsTrendingOpen] = useState(false);

  // Reuses the same data source (useNewsFeed) and the same component
  // (TrendingTopicsCard) as the desktop homepage rail — no separate
  // fetch/filter logic duplicated here, just a different place to show
  // it. This is how Trending Topics stays reachable on mobile/tablet,
  // where the homepage rail is hidden (see dashboard.css).
  const { articles } = useNewsFeed();
  const trending = useMemo(() => getTrendingArticles(articles), [articles]);

  return (
    <>
      <aside className={`sidebar ${isOpen ? "is-open" : ""}`}>
        <Link to="/" className="sidebar__brand">
          <span className="sidebar__brand-mark">
            <Icon name="radio" />
          </span>
          Next<span>Tech</span> Daily
        </Link>

        <span className="sidebar__section-label">Menu</span>
        <nav className="sidebar__nav">
          {MAIN_LINKS.map((link) => (
            <Link
              key={link.to}
              to={link.to}
              className={`sidebar__link ${location.pathname === link.to ? "is-active" : ""}`}
              onClick={onClose}
            >
              <Icon name={link.icon} /> {link.label}
            </Link>
          ))}
        </nav>

        <span className="sidebar__section-label">Quick Access</span>
        <nav className="sidebar__nav">
          {AI_LINKS.map((link) => (
            <Link
              key={link.to}
              to={link.to}
              className={`sidebar__link ${location.pathname === link.to ? "is-active" : ""}`}
              onClick={onClose}
            >
              <Icon name={link.icon} /> {link.label}
            </Link>
          ))}

          <button
            type="button"
            className={`sidebar__link sidebar__link--expandable ${isTrendingOpen ? "is-open" : ""}`}
            onClick={() => setIsTrendingOpen((v) => !v)}
            aria-expanded={isTrendingOpen}
          >
            <Icon name="flame" /> Trending Topics
            <Icon name="chevron-down" className="sidebar__link-chevron" />
          </button>
          {isTrendingOpen && (
            <div className="sidebar__trending-panel">
              <TrendingTopicsCard trending={trending} showHeading={false} />
            </div>
          )}
        </nav>

        <div className="sidebar__spacer" />

        <div className="sidebar__upgrade">
          <p><strong>You're on the Free plan.</strong> Upgrade for unlimited AI summaries.</p>
          <Link to="/settings" className="btn btn-primary btn-sm btn-block" onClick={onClose}>
            Upgrade
          </Link>
        </div>

        <Link to="/profile" className="sidebar__footer" onClick={onClose}>
          <img src="https://i.pravatar.cc/64?img=68" alt="" />
          <span className="sidebar__footer-info">
            <b>Alex Morgan</b>
            <span>alex@newsmind.ai</span>
          </span>
          <Icon name="settings" style={{ width: 16, height: 16, color: "var(--text-muted)" }} />
        </Link>
      </aside>

      <div className={`sidebar__overlay ${isOpen ? "is-open" : ""}`} onClick={onClose} />
    </>
  );
}
