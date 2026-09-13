import { useEffect } from "react";
import { useLocation } from "react-router-dom";

/**
 * React Router (in the plain BrowserRouter + Routes form this app uses,
 * not the newer data-router APIs) does NOT scroll to top on navigation
 * by default — it's a client-side route change, not a real page load,
 * so the browser simply keeps whatever scroll offset it already had.
 *
 * This is why opening an article (e.g. via a related-story "Read More")
 * could land scrolled partway down the new page — including, on a
 * category-overlapping related article, landing inside a "Related
 * stories" section that itself legitimately contains the article you
 * just came from, which can look like "it just reloaded the same
 * article" even though the navigation and data are correct (verified
 * separately: clicking a related card does fetch and render that
 * article's own data — see PROJECT_CONTEXT.md).
 *
 * Depends only on `pathname`, not the full location — so changing just
 * the search string (e.g. NewsCard's "Explain Simply" linking to the
 * same article with `?mode=simple`) does NOT reset scroll. That's a
 * same-page mode toggle, not a new page, and resetting scroll for it
 * would be the "breaking normal in-page scrolling" this deliberately
 * avoids.
 */
export default function ScrollToTop() {
  const { pathname } = useLocation();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  return null;
}
