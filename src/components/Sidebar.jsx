import { Link, useLocation } from "react-router-dom";
import Icon from "./Icon";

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

        <span className="sidebar__section-label">AI Tools</span>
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
