import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import BrandMark from "../components/BrandMark";
import Icon from "../components/Icon";
import PasswordRequirements from "../components/PasswordRequirements";
import { useAuth } from "../context/AuthContext";
import { validatePassword, PASSWORD_MIN_LENGTH } from "../lib/authValidation";
import { mapAuthError } from "../lib/authErrors";

/**
 * ResetPassword — step 2 of Supabase password recovery, reached from the email
 * link. The Supabase client (detectSessionInUrl: true) exchanges the recovery
 * token in the URL for a temporary session on load; AuthContext then exposes
 * that session as `user`. So arrival is detected by: a recovery session being
 * present (user) — or, if the link was bad/expired, an error in the URL hash.
 *
 * Enforces the SAME password policy as signup (shared authValidation), rejects
 * mismatch, prevents reusing the current password (Supabase `same_password`),
 * calls updateUser({ password }), surfaces only safe mapped errors, shows a
 * clear success state, and blocks repeat submits.
 */
export default function ResetPassword() {
  const { user, loading, isConfigured, updatePassword, signOut } = useAuth();
  const navigate = useNavigate();

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(false);

  // A bad/expired/used recovery link comes back as an error in the URL hash
  // fragment (e.g. #error=access_denied&error_description=...). Read it once.
  const linkError = useMemo(() => {
    if (typeof window === "undefined") return null;
    const hash = window.location.hash?.startsWith("#") ? window.location.hash.slice(1) : "";
    const params = new URLSearchParams(hash);
    if (!params.get("error")) return null;
    const desc = params.get("error_description");
    return desc ? decodeURIComponent(desc.replace(/\+/g, " ")) : "This reset link is invalid or has expired.";
  }, []);

  // Clear the sensitive recovery token from the address bar once the client has
  // consumed it, so it isn't left in history / shoulder-surfable.
  useEffect(() => {
    if (typeof window !== "undefined" && window.location.hash) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    if (!validatePassword(password).valid) {
      setError("Password does not meet the required requirements.");
      return;
    }
    if (password !== confirm) {
      setError("Passwords don't match.");
      return;
    }

    setSubmitting(true);
    const { error: updateError } = await updatePassword(password);
    setSubmitting(false);

    if (updateError) {
      // Supabase rejects reusing the current password with code `same_password`.
      if (updateError.code === "same_password" || /different from the old password/i.test(updateError.message || "")) {
        setError("Your new password must be different from your current password.");
        return;
      }
      setError(mapAuthError(updateError, { context: "reset-password" }));
      return;
    }

    setDone(true);
  };

  const finish = async () => {
    // End the temporary recovery session so the user signs in fresh with the
    // new password — the clearest confirmation that it works.
    await signOut();
    navigate("/login", { replace: true });
  };

  // Not configured.
  if (!isConfigured) {
    return (
      <ResetShell title="Password reset unavailable">
        <p className="login__lede">
          Password reset isn't configured yet. Add Supabase credentials to enable accounts.
        </p>
        <div className="login__divider" />
        <Link to="/login" className="btn btn-primary btn-block btn-lg">Back to sign in</Link>
      </ResetShell>
    );
  }

  // Success.
  if (done) {
    return (
      <ResetShell title="Password updated">
        <p className="login__lede">Your password has been changed. Sign in with your new password to continue.</p>
        <p className="login__notice login__notice--success" role="status">You're all set.</p>
        <div className="login__divider" />
        <button type="button" className="btn btn-primary btn-block btn-lg" onClick={finish}>
          Continue to sign in
        </button>
      </ResetShell>
    );
  }

  // Still restoring the session from the link.
  if (loading) {
    return (
      <ResetShell title="Preparing your reset…">
        <p className="login__lede">One moment while we verify your reset link.</p>
      </ResetShell>
    );
  }

  // Bad/expired link, or arrived here without a recovery session.
  if (linkError || !user) {
    return (
      <ResetShell title="Reset link invalid or expired">
        <p className="login__lede">
          This password reset link is invalid or has expired. Request a new one and try again.
        </p>
        {linkError && (
          <p className="login__notice login__notice--error" role="alert">{linkError}</p>
        )}
        <div className="login__divider" />
        <Link to="/forgot-password" className="btn btn-primary btn-block btn-lg">Request a new link</Link>
        <Link to="/login" className="login__continue">
          <Icon name="arrow-left" /> Back to sign in
        </Link>
      </ResetShell>
    );
  }

  // Recovery session present → let them set a new password.
  return (
    <ResetShell title="Choose a new password.">
      <p className="login__lede">
        Enter a new password for your account. Make it something you haven't used here before.
      </p>

      <form className="login__form" onSubmit={handleSubmit} noValidate>
        <label className="login__field">
          <span>New password</span>
          <div className="login__password">
            <input
              type={showPassword ? "text" : "password"}
              name="new-password"
              autoComplete="new-password"
              placeholder={`At least ${PASSWORD_MIN_LENGTH} characters`}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={submitting}
            />
            <button
              type="button"
              className="login__password-toggle"
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-pressed={showPassword}
              onClick={() => setShowPassword((v) => !v)}
            >
              <Icon name={showPassword ? "eye-off" : "eye"} />
            </button>
          </div>
        </label>

        <PasswordRequirements password={password} />

        <label className="login__field">
          <span>Confirm new password</span>
          <input
            type={showPassword ? "text" : "password"}
            name="confirm-password"
            autoComplete="new-password"
            placeholder="Re-enter your new password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            disabled={submitting}
          />
        </label>

        {error && (
          <p className="login__notice login__notice--error" role="alert">{error}</p>
        )}

        <button type="submit" className="btn btn-primary btn-block btn-lg" disabled={submitting}>
          {submitting ? "Updating…" : "Update password"}
        </button>
      </form>
    </ResetShell>
  );
}

/** Shared panel chrome so every ResetPassword state looks identical. */
function ResetShell({ title, children }) {
  return (
    <div className="login">
      <div className="login__panel">
        <Link to="/" className="login__brand">
          <span className="login__brand-mark"><BrandMark className="brand-mark__img" /></span>
          Next<span>Tech</span> Daily
        </Link>
        <h1 className="login__title">{title}</h1>
        {children}
      </div>
    </div>
  );
}
