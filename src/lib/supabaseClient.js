import { createClient } from "@supabase/supabase-js";

/**
 * Single Supabase client for the whole app. Do NOT call createClient anywhere
 * else — import { supabase } from here so there is exactly one auth instance
 * (one session, one token-refresh timer, one storage key).
 *
 * Only the PUBLISHABLE (anon) key belongs in the frontend. It is safe to ship
 * in the bundle because Row Level Security — not key secrecy — is what protects
 * data. The service-role key must NEVER appear in any VITE_ var or client code.
 *
 * When the two env vars are absent (e.g. a fresh clone before credentials are
 * added), we export `supabase = null` and `isSupabaseConfigured = false` rather
 * than throwing, so the app still builds and public news/market pages keep
 * working. The auth layer degrades to an honest "not configured yet" state.
 */
const url = import.meta.env.VITE_SUPABASE_URL;
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export const isSupabaseConfigured = Boolean(url && publishableKey);

if (!isSupabaseConfigured && import.meta.env.DEV) {
  // Value-free dev warning only — never log the key itself.
  console.warn(
    "[supabase] VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY are not set. " +
      "Authentication is disabled until they are added to your local .env."
  );
}

export const supabase = isSupabaseConfigured
  ? createClient(url, publishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;
