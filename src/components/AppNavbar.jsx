import { useState } from "react";
import { useNavigate } from "react-router-dom";
import Icon from "./Icon";
import ThemeToggle from "./ThemeToggle";
import ProfileDropdown from "./ProfileDropdown";

export default function AppNavbar({ title, subtitle, onSidebarToggle }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");

  // Search is a real navigation to the Explore hub, which queries the backend
  // against the whole stored dataset (not just the ~50 loaded into the feed).
  // Submitting with an empty box just opens Explore's discovery view — no
  // request is made for an empty query.
  const submitSearch = (e) => {
    e.preventDefault();
    const term = query.trim();
    navigate(term ? `/explore?q=${encodeURIComponent(term)}` : "/explore");
  };

  return (
    <header className="navbar navbar--app">
      <div className="navbar__inner">
        <button
          className="navbar__sidebar-toggle"
          data-sidebar-toggle
          aria-label="Toggle menu"
          onClick={onSidebarToggle}
        >
          <Icon name="menu" />
        </button>

        <div className="navbar__page-title">
          <h1>{title}</h1>
          <span>{subtitle}</span>
        </div>

        <form className="search-bar" role="search" onSubmit={submitSearch}>
          <button type="submit" className="search-bar__icon" aria-label="Search">
            <Icon name="search" />
          </button>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search stories, topics, sources..."
            aria-label="Search stories, topics, sources"
          />
          {query && (
            <button
              type="button"
              className="search-bar__clear"
              aria-label="Clear search"
              onClick={() => setQuery("")}
            >
              <Icon name="x" />
            </button>
          )}
        </form>

        <div className="navbar__actions">
          {/* Compact search entry point for narrow widths where the full search
              bar is hidden — routes to the same Explore hub. */}
          <button
            className="btn-icon navbar__search-mobile"
            aria-label="Search"
            onClick={() => navigate("/explore")}
          >
            <Icon name="search" />
          </button>
          <button className="btn-icon" aria-label="Notifications">
            <Icon name="bell" />
          </button>
          <ThemeToggle />
          <ProfileDropdown />
        </div>
      </div>
    </header>
  );
}
