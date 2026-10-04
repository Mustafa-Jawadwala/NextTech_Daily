import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { supabase } from "../lib/supabaseClient";
import { useAuth } from "./AuthContext";

const BookmarksContext = createContext(null);

/**
 * Account-backed bookmarks. Supabase is the source of truth
 * (table public.bookmarks, RLS-scoped to auth.uid() — see
 * supabase/migrations/0001_bookmarks.sql). This provider holds only the CURRENT
 * user's saved article_ids in memory (newest saved first) and keeps them in
 * sync with the database:
 *   - on sign-in  -> load the user's rows
 *   - on sign-out -> clear the in-memory list (no previous user's saves linger)
 *   - toggle(id)  -> optimistic UI + insert/delete of exactly ONE own row
 *
 * The table stores only a REFERENCE (article_id) — MongoDB remains the source
 * of truth for article content, hydrated separately via useBookmarkedArticles
 * (POST /api/news/by-ids). The { bookmarks, has, toggle } API shape is
 * preserved so existing readers (Bookmarks, Profile, Settings, NewsCard) keep
 * working; `toggle` is now async and `configured` reports whether persistence
 * is actually available (a signed-in user + a configured Supabase client).
 */
export function BookmarksProvider({ children }) {
  const { user } = useAuth();
  const [bookmarks, setBookmarks] = useState([]);
  const [loading, setLoading] = useState(false);

  const configured = Boolean(user && supabase);

  // Load (on sign-in) / clear (on sign-out). RLS restricts SELECT to the
  // caller's own rows; the explicit user_id filter is belt-and-suspenders.
  useEffect(() => {
    if (!user || !supabase) {
      setBookmarks([]);
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    supabase
      .from("bookmarks")
      .select("article_id, created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          console.warn("[bookmarks] load failed:", error.message);
          setBookmarks([]);
        } else {
          setBookmarks((data || []).map((row) => row.article_id));
        }
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [user]);

  const has = useCallback((id) => bookmarks.includes(id), [bookmarks]);

  /**
   * Save or remove one article for the signed-in user. Optimistically updates
   * the in-memory list, then persists exactly one own row, rolling back on
   * failure. Returns the resulting saved-state (true = now saved). A no-op that
   * returns false while logged out — the UI gates bookmarking behind the
   * account prompt in that case.
   */
  const toggle = useCallback(
    async (id) => {
      if (!user || !supabase || !id) return false;

      const currentlyHas = bookmarks.includes(id);
      // Optimistic: newest-saved first, and never duplicate an id.
      setBookmarks((prev) =>
        currentlyHas ? prev.filter((x) => x !== id) : [id, ...prev.filter((x) => x !== id)]
      );

      try {
        if (currentlyHas) {
          const { error } = await supabase
            .from("bookmarks")
            .delete()
            .eq("user_id", user.id)
            .eq("article_id", id);
          if (error) throw error;
          return false;
        }
        const { error } = await supabase
          .from("bookmarks")
          .insert({ user_id: user.id, article_id: id });
        // 23505 = unique_violation: already saved (e.g. another tab). Treat as success.
        if (error && error.code !== "23505") throw error;
        return true;
      } catch (err) {
        console.warn("[bookmarks] save failed:", err.message);
        // Roll back to the true prior state.
        setBookmarks((prev) =>
          currentlyHas ? [id, ...prev.filter((x) => x !== id)] : prev.filter((x) => x !== id)
        );
        return currentlyHas;
      }
    },
    [user, bookmarks]
  );

  return (
    <BookmarksContext.Provider value={{ bookmarks, has, toggle, loading, configured }}>
      {children}
    </BookmarksContext.Provider>
  );
}

export function useBookmarks() {
  const ctx = useContext(BookmarksContext);
  if (!ctx) throw new Error("useBookmarks must be used within a BookmarksProvider");
  return ctx;
}
