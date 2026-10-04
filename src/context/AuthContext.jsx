import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { supabase, isSupabaseConfigured } from "../lib/supabaseClient";

/**
 * The single source of truth for authentication state. Every component reads
 * auth through useAuth() — no component initializes Supabase or subscribes to
 * auth events on its own.
 *
 * Exposes: user, session, loading, isConfigured, signIn, signUp, signOut,
 * resetPasswordForEmail, updatePassword.
 * - loading is true until the initial session is restored (on refresh) so
 *   guards don't flash the login page before we know who's signed in.
 * - session persistence + token refresh are handled by the client (see
 *   supabaseClient.js); onAuthStateChange keeps this context in sync across
 *   tabs, sign-in, sign-out, and silent refreshes.
 * - a browser localStorage value alone is never trusted: user/session come
 *   only from Supabase's verified session, and protected data is additionally
 *   guarded server-side by RLS.
 */
const AuthContext = createContext(null);

// Stable placeholder result returned by the auth actions before Supabase
// credentials are configured — module-scoped so it never churns the useMemo.
const NOT_CONFIGURED = { data: null, error: { message: "Sign-in isn't configured yet." } };

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      // No credentials yet — nothing to restore; resolve loading so the UI
      // renders its logged-out state instead of hanging on a spinner.
      setLoading(false);
      return;
    }

    let active = true;

    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session ?? null);
      setUser(data.session?.user ?? null);
      setLoading(false);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next ?? null);
      setUser(next?.user ?? null);
      setLoading(false);
    });

    return () => {
      active = false;
      sub?.subscription?.unsubscribe();
    };
  }, []);

  const value = useMemo(
    () => ({
      user,
      session,
      loading,
      isConfigured: isSupabaseConfigured,
      signIn: (email, password) =>
        isSupabaseConfigured
          ? supabase.auth.signInWithPassword({ email, password })
          : Promise.resolve(NOT_CONFIGURED),
      // signUp accepts an optional display name, stored on the Supabase Auth
      // user as user_metadata.full_name (never a separate profile table, never
      // the password). Called as signUp(email, password) it still works —
      // fullName is simply omitted — so existing callers/users are unaffected.
      signUp: (email, password, fullName) => {
        if (!isSupabaseConfigured) return Promise.resolve(NOT_CONFIGURED);
        const name = typeof fullName === "string" ? fullName.trim() : "";
        return supabase.auth.signUp({
          email,
          password,
          ...(name ? { options: { data: { full_name: name } } } : {}),
        });
      },
      signOut: () =>
        isSupabaseConfigured ? supabase.auth.signOut() : Promise.resolve({ error: null }),
      // Sends the password-recovery email. redirectTo is derived from the
      // running origin (window.location.origin) so the same code works in dev
      // and in any deployment — no hard-coded localhost, no invented domain.
      // The target origin + "/reset-password" must be allow-listed in the
      // Supabase Dashboard's Auth → URL Configuration → Redirect URLs.
      resetPasswordForEmail: (email) => {
        if (!isSupabaseConfigured) return Promise.resolve(NOT_CONFIGURED);
        const redirectTo =
          typeof window !== "undefined" ? `${window.location.origin}/reset-password` : undefined;
        return supabase.auth.resetPasswordForEmail(email, redirectTo ? { redirectTo } : undefined);
      },
      // Sets a new password for the user in the currently-active session. On the
      // reset flow this runs under the temporary recovery session that
      // detectSessionInUrl established from the email link.
      updatePassword: (password) =>
        isSupabaseConfigured
          ? supabase.auth.updateUser({ password })
          : Promise.resolve(NOT_CONFIGURED),
    }),
    [user, session, loading]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}
