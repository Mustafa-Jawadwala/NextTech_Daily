import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabaseClient";
import { useAuth } from "../context/AuthContext";

/**
 * Account-backed notification PREFERENCES for the signed-in user.
 *
 * Supabase is the source of truth (table public.notification_preferences,
 * RLS-scoped to auth.uid() — see supabase/migrations/0002_notification_preferences.sql).
 * This hook holds only the CURRENT user's three opt-ins in memory and keeps
 * them in sync with the database:
 *   - on sign-in  -> load the user's row (or fall back to defaults if none yet)
 *   - on sign-out -> reset to defaults, so no previous user's choices linger
 *   - update()    -> optimistic UI + upsert of exactly ONE own row
 *
 * Nothing is written to localStorage. Ownership is enforced server-side by RLS:
 * the user_id we send must equal the JWT's auth.uid() or the write is rejected.
 *
 * These are preferences only — the app generates no notification messages, so
 * this hook never surfaces alerts or unread counts.
 */

const DEFAULTS = {
  news_updates: true,
  market_updates: true,
  product_updates: false,
};

export function useNotificationPreferences() {
  const { user } = useAuth();
  const [prefs, setPrefs] = useState(DEFAULTS);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  // Guards concurrent writes so a fast series of toggles can't interleave.
  const saving = useRef(false);

  const configured = Boolean(user && supabase);

  // Load (on sign-in) / reset (on sign-out). RLS restricts SELECT to the
  // caller's own row; the explicit user_id filter is belt-and-suspenders.
  useEffect(() => {
    if (!user || !supabase) {
      setPrefs(DEFAULTS);
      setLoading(false);
      setError(null);
      return;
    }

    let active = true;
    setLoading(true);
    setError(null);
    supabase
      .from("notification_preferences")
      .select("news_updates, market_updates, product_updates")
      .eq("user_id", user.id)
      .maybeSingle()
      .then(({ data, error: err }) => {
        if (!active) return;
        if (err) {
          console.warn("[notifications] load failed:", err.message);
          setError(err.message);
          setPrefs(DEFAULTS);
        } else if (data) {
          setPrefs({
            news_updates: Boolean(data.news_updates),
            market_updates: Boolean(data.market_updates),
            product_updates: Boolean(data.product_updates),
          });
        } else {
          // No row yet — the user has never changed a preference. Show the
          // defaults; the row is created on the first update().
          setPrefs(DEFAULTS);
        }
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [user]);

  /**
   * Set one preference and persist the whole row. Optimistically updates the
   * UI, then upserts the current user's single row, rolling back on failure.
   * Returns true on success, false otherwise (including while logged out).
   */
  const update = useCallback(
    async (key, value) => {
      if (!user || !supabase || !(key in DEFAULTS)) return false;
      if (saving.current) return false;
      saving.current = true;

      const previous = prefs;
      const next = { ...prefs, [key]: value };
      setPrefs(next); // optimistic

      try {
        const { error: err } = await supabase
          .from("notification_preferences")
          .upsert(
            { user_id: user.id, ...next, updated_at: new Date().toISOString() },
            { onConflict: "user_id" }
          );
        if (err) throw err;
        setError(null);
        return true;
      } catch (err) {
        console.warn("[notifications] save failed:", err.message);
        setError(err.message);
        setPrefs(previous); // roll back to the true state
        return false;
      } finally {
        saving.current = false;
      }
    },
    [user, prefs]
  );

  return { prefs, loading, error, configured, update };
}
