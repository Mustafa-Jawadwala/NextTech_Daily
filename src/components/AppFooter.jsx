import { Link } from "react-router-dom";
import Icon from "./Icon";

/**
 * A compact, minimal footer for the logged-in app (Dashboard, Global
 * News, Categories, Countries, Bookmarks, Digest, AI Assistant,
 * Profile, Settings, article pages) — rendered once by AppLayout so
 * it appears consistently site-wide.
 *
 * Distinct from Landing's Footer.jsx (components/Footer.jsx), which is
 * a larger marketing footer (social links, "How it works" anchors,
 * account links) appropriate for the logged-out landing page only —
 * that component is untouched and still used only there.
 *
 * Only links to routes that actually exist in App.jsx. No About/
 * Contact/Privacy/Terms — those pages don't exist in this app, and
 * inventing placeholder links for them isn't appropriate.
 */
export default function AppFooter() {
  return (
    <footer className="app-footer">
      <div className="app-footer__inner">
        <Link to="/dashboard" className="app-footer__brand">
          <span className="app-footer__brand-mark"><Icon name="radio" /></span>
          Next<span>Tech</span> Daily
        </Link>

        <nav className="app-footer__links">
          <Link to="/dashboard">Home</Link>
          <Link to="/news">Global News</Link>
          <Link to="/digest">Daily Digest</Link>
          <Link to="/ai-assistant">AI Assistant</Link>
          <Link to="/settings">Settings</Link>
        </nav>

        <span className="app-footer__copyright">© {new Date().getFullYear()} NextTech Daily</span>
      </div>
    </footer>
  );
}
