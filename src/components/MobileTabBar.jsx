import { Link, useLocation } from "react-router-dom";
import Icon from "./Icon";

// Five primary destinations for phones/small tablets. HOME / EXPLORE / AI /
// BRIEF are real routes; MENU is an action that opens the existing off-canvas
// sidebar drawer rather than competing with it — so the drawer stays the single
// source of full navigation and this bar is just the fast path to the essentials.
const TABS = [
  { to: "/dashboard", label: "Home", icon: "home" },
  { to: "/explore", label: "Explore", icon: "compass" },
  { to: "/ai-assistant", label: "AI", icon: "bot" },
  { to: "/digest", label: "Brief", icon: "newspaper" },
];

export default function MobileTabBar({ onMenu }) {
  const location = useLocation();

  return (
    <nav className="mobile-tabbar" aria-label="Primary">
      {TABS.map((tab) => {
        const isActive = location.pathname === tab.to;
        return (
          <Link
            key={tab.to}
            to={tab.to}
            className={`mobile-tabbar__tab ${isActive ? "is-active" : ""}`}
            aria-current={isActive ? "page" : undefined}
          >
            <Icon name={tab.icon} />
            <span>{tab.label}</span>
          </Link>
        );
      })}
      <button type="button" className="mobile-tabbar__tab" aria-label="Open menu" onClick={onMenu}>
        <Icon name="menu" />
        <span>Menu</span>
      </button>
    </nav>
  );
}
