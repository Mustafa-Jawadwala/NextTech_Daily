import { useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import Icon from "./Icon";
import { TrendingTopicsCard } from "./HomeRailCards";
import { useNewsFeed } from "../hooks/useNewsFeed";
import { getTrendingArticles } from "../lib/utils";

// Publication-style section index. Routes are unchanged — only the grouping
// and labels are editorial. Countries (/countries stays a working route) and
// Market Intelligence (no page yet) are intentionally not surfaced here in
// this phase; their navigation role is decided in later phases.
const DISCOVER_LINKS = [
  { to: "/dashboard", label: "Home", icon: "home" },
  { to: "/news", label: "Global News", icon: "globe" },
  { to: "/categories", label: "Categories", icon: "shapes" },
];

const UNDERSTAND_LINKS = [
  { to: "/ai-assistant", label: "AI Assistant", icon: "bot" },
  { to: "/digest", label: "Daily Digest", icon: "mail" },
];

const UTILITY_LINKS = [
  { to: "/bookmarks", label: "Bookmarks", icon: "bookmark" },
  { to: "/profile", label: "Profile", icon: "user" },
  { to: "/settings", label: "Settings", icon: "settings" },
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

        <span className="sidebar__section-label">Discover</span>
        <nav className="sidebar__nav">
          {DISCOVER_LINKS.map((link) => (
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

        <span className="sidebar__section-label">Understand</span>
        <nav className="sidebar__nav">
          {UNDERSTAND_LINKS.map((link) => (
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

        <span className="sidebar__section-label">Utility</span>
        <nav className="sidebar__nav">
          {UTILITY_LINKS.map((link) => (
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

        <div className="sidebar__spacer" />

        <div className="sidebar__account">
          <p className="sidebar__account-title">Make NextTechDaily yours</p>
          <p>Sign in to save stories and manage your preferences.</p>
          <div className="sidebar__account-actions">
            <Link to="/login" className="btn btn-primary btn-sm btn-block" onClick={onClose}>
              Sign in
            </Link>
            <Link to="/login" className="btn btn-ghost btn-sm btn-block" onClick={onClose}>
              Create account
            </Link>
          </div>
        </div>
      </aside>

      <div className={`sidebar__overlay ${isOpen ? "is-open" : ""}`} onClick={onClose} />
    </>
  );
}
