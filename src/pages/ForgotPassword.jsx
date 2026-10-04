import { useState } from "react";
import { Link } from "react-router-dom";
import Icon from "../components/Icon";
import BrandMark from "../components/BrandMark";
import { useAuth } from "../context/AuthContext";
import { isValidEmail } from "../lib/authValidation";
import { mapAuthError } from "../lib/authErrors";

/**
 * ForgotPassword — step 1 of Supabase password recovery. Reuses the .login
 * styles (no separate design system).
 *
 * Enumeration-safe by design: whatever the real outcome, a valid-format email
 * submit lands on the SAME neutral "if an account exists, we sent a link"
 * confirmation. We never say whether the address is registered. The provider
 * error is only surfaced (via the safe mapper) for hard failures like rate
 * limiting or a network/service outage — never to reveal account existence.
 */
export default function ForgotPassword() {
  const { resetPasswordForEmail, isConfigured } = useAuth();

  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [sent, setSent] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    if (!isConfigured) {
      setError("Password reset isn't configured yet. Add Supabase credentials to enable accounts.");
      return;
    }
    if (!isValidEmail(email)) {
      setError("Please enter a valid email address.");
      return;
    }

    setLoading(true);
    const { error: resetError } = await resetPasswordForEmail(email.trim());
    setLoading(false);

    // Rate-limit / network / service errors are real and worth surfacing (safely).
    // Anything else resolves to the same neutral confirmation below — we never
    // reveal whether the address belongs to an account.
    if (resetError && (resetError.status === 429 || /rate|network|fetch|failed/i.test(resetError.message || ""))) {
      setError(mapAuthError(resetError, { context: "forgot-password" }));
      return;
    }

    setSent(true);
  };

  if (sent) {
    return (
      <div className="login">
        <div className="login__panel">
          <Link to="/" className="login__brand">
            <span className="login__brand-mark"><BrandMark className="brand-mark__img" /></span>
            Next<span>Tech</span> Daily
          </Link>
          <h1 className="login__title">Check your email</h1>
          <p className="login__lede">
            If an account exists for <strong>{email.trim()}</strong>, we've sent a link to
            reset your password. The link expires shortly, so use it soon.
          </p>
          <p className="login__notice login__notice--success" role="status">
            Didn't get it? Check your spam folder, or try again in a few minutes.
          </p>
          <div className="login__divider" />
          <Link to="/login" className="btn btn-primary btn-block btn-lg">Back to sign in</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="login">
      <div className="login__panel">
        <Link to="/" className="login__brand">
          <span className="login__brand-mark"><BrandMark className="brand-mark__img" /></span>
          Next<span>Tech</span> Daily
        </Link>

        <h1 className="login__title">Reset your password.</h1>
        <p className="login__lede">
          Enter the email associated with your account and we'll send you a link
          to choose a new password.
        </p>

        <form className="login__form" onSubmit={handleSubmit} noValidate>
          <label className="login__field">
            <span>Email</span>
            <input
              type="email"
              name="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={loading}
            />
          </label>

          {error && (
            <p className="login__notice login__notice--error" role="alert">{error}</p>
          )}

          <button type="submit" className="btn btn-primary btn-block btn-lg" disabled={loading}>
            {loading ? "Sending link…" : "Send reset link"}
          </button>

          <p className="login__create">
            Remembered it?{" "}
            <Link to="/login" className="login__create-link">Back to sign in</Link>
          </p>
        </form>

        <div className="login__divider" />

        <Link to="/dashboard" className="login__continue">
          <Icon name="arrow-left" /> Continue reading without an account
        </Link>
      </div>
    </div>
  );
}
