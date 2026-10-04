import { Link } from "react-router-dom";
import BrandMark from "./BrandMark";

/**
 * The site-wide editorial footer for the logged-in app (Dashboard, Global
 * News, Categories, Bookmarks, Digest, AI Assistant, Profile,
 * Settings, article pages) — rendered once by AppLayout so it appears
 * consistently everywhere the app shell is used.
 *
 * Distinct from Landing's marketing Footer.jsx, which stays as-is for the
 * logged-out landing page only.
 *
 * Every link points to a route that actually exists in App.jsx. The groups
 * mirror the sidebar's own Discover / Understand / Account structure, so the
 * footer reinforces the product's real information architecture rather than
 * inventing About / Press / Careers / Privacy pages that don't exist. The
 * strapline states plainly how the product works (AI summaries + fact-checks
 * over sourced reporting) — a truthful description, not a marketing claim.
 */

const FOOTER_GROUPS = [
  {
    heading: "Discover",
    links: [
      { to: "/dashboard", label: "Today" },
      { to: "/news", label: "Tech & AI News" },
      { to: "/categories", label: "Categories" },
      { to: "/bookmarks", label: "Bookmarks" },
    ],
  },
  {
    heading: "Understand",
    links: [
      { to: "/ai-assistant", label: "AI Assistant" },
      { to: "/digest", label: "Daily Digest" },
    ],
  },
  {
    heading: "Company",
    links: [
      { to: "/about", label: "About" },
      { to: "/contact", label: "Contact" },
    ],
  },
  {
    heading: "Account",
    links: [
      { to: "/profile", label: "Profile" },
      { to: "/settings", label: "Settings" },
      { to: "/login", label: "Sign in" },
    ],
  },
];

export default function AppFooter() {
  return (
    <footer className="app-footer">
      <div className="app-footer__inner">
        <div className="app-footer__brand-col">
          <Link to="/dashboard" className="app-footer__brand">
            <span className="app-footer__brand-mark"><BrandMark className="brand-mark__img" /></span>
            Next<span>Tech</span> Daily
          </Link>
          <p className="app-footer__mission">
            A daily technology briefing. Every story is summarized and fact-checked by our AI
            layer, and always links back to the original reporting.
          </p>
        </div>

        <nav className="app-footer__nav" aria-label="Footer">
          {FOOTER_GROUPS.map((group) => (
            <div className="app-footer__group" key={group.heading}>
              <h2 className="app-footer__group-title">{group.heading}</h2>
              <ul>
                {group.links.map((link) => (
                  <li key={link.to}>
                    <Link to={link.to}>{link.label}</Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </div>

      <div className="app-footer__bar">
        <span className="app-footer__copyright">© {new Date().getFullYear()} NextTech Daily</span>
        <span className="app-footer__note">AI-assisted summaries · Original sources always linked</span>
      </div>
    </footer>
  );
}
