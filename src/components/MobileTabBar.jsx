import { Link, useLocation } from "react-router-dom";
import Icon from "./Icon";

// Five primary destinations for phones/small tablets. All five are real routes.
// The off-canvas sidebar drawer remains the single source of full navigation and
// is opened from the external navbar hamburger — this bar is just the fast path
// to the essentials, so it does not duplicate that menu.
const TABS = [
  { to: "/dashboard", label: "Home", icon: "home" },
  { to: "/explore", label: "Explore", icon: "compass" },
  { to: "/ai-assistant", label: "AI", icon: "bot" },
  { to: "/digest", label: "Brief", icon: "newspaper" },
  { to: "/profile", label: "Profile", icon: "user" },
];

export default function MobileTabBar() {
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
    </nav>
  );
}
