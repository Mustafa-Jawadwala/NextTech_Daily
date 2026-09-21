import { createContext, useContext, useState } from "react";

const BookmarksContext = createContext(null);

/**
 * Bookmarks are a personal, account-required feature. Because no real
 * authentication backend exists yet, anonymous bookmark persistence is
 * disabled in this phase: the store stays empty in memory and nothing is
 * written to localStorage. The bookmark UI (NewsCard / NewsDetails) routes a
 * bookmark click to the account prompt instead of calling toggle().
 *
 * The { bookmarks, has, toggle } API shape is preserved so pages that read it
 * (Bookmarks, Profile, Settings) keep rendering (as an empty list). When real
 * authentication lands, this provider will be replaced with account-backed,
 * persistent bookmarks — see the phased plan.
 */
export function BookmarksProvider({ children }) {
  // In-memory only, always starts empty. No localStorage read/write.
  const [bookmarks] = useState([]);

  const has = (id) => bookmarks.includes(id);

  // No-op while unauthenticated: bookmarking is gated behind the account
  // prompt at the UI layer, so this is never reached from a bookmark button.
  // Kept callable (e.g. Settings' clear-all loop) without persisting.
  const toggle = () => false;

  return (
    <BookmarksContext.Provider value={{ bookmarks, has, toggle }}>
      {children}
    </BookmarksContext.Provider>
  );
}

export function useBookmarks() {
  const ctx = useContext(BookmarksContext);
  if (!ctx) throw new Error("useBookmarks must be used within a BookmarksProvider");
  return ctx;
}
