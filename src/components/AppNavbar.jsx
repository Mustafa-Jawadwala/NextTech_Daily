import Icon from "./Icon";
import ThemeToggle from "./ThemeToggle";
import ProfileDropdown from "./ProfileDropdown";

export default function AppNavbar({ title, subtitle, onSidebarToggle }) {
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

        <div className="search-bar">
          <Icon name="search" />
          <input type="text" placeholder="Search stories, topics, sources..." />
        </div>

        <div className="navbar__actions">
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
