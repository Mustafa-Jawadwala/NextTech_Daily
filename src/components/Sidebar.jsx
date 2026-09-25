import { Link, useLocation } from "react-router-dom";
import Icon from "./Icon";
import BrandMark from "./BrandMark";

// Publication-style section index. Routes are unchanged — only the grouping
// and labels are editorial. "Explore" is the discovery hub (/explore): search
// across the whole dataset plus topics, categories, and sources. It replaces
// the old "Trending Topics" expandable, which showed no honest velocity signal.
const DISCOVER_LINKS = [
  { to: "/dashboard", label: "Home", icon: "home" },
  { to: "/explore", label: "Explore", icon: "compass" },
  { to: "/news", label: "Global News", icon: "globe" },
  { to: "/categories", label: "Categories", icon: "shapes" },
];

const UNDERSTAND_LINKS = [
  { to: "/market", label: "Market Intelligence", icon: "activity" },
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

  return (
    <>
      <aside className={`sidebar ${isOpen ? "is-open" : ""}`}>
        <Link to="/" className="sidebar__brand">
          <span className="sidebar__brand-mark">
            <BrandMark className="brand-mark__img" />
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
