import { useState } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import Icon from "../components/Icon";
import BrandMark from "../components/BrandMark";
import { useAuth } from "../context/AuthContext";
import { isValidEmail } from "../lib/authValidation";
import { mapAuthError } from "../lib/authErrors";

/**
 * Login — Editorial Light authentication page, wired to Supabase Auth.
 *
 * Honesty: it never fakes a session. On submit it calls the real
 * signInWithPassword via useAuth(); a failure shows the provider's error, a
 * success lets AuthContext's onAuthStateChange update state and we redirect to
 * wherever the user was headed (ProtectedRoute stashes that in
 * location.state.from) or the dashboard. If Supabase isn't configured we say so
 * plainly instead of pretending. Reading never requires an account — the
 * prominent "Continue reading without an account" route stays.
 */
export default function Login() {
  const { signIn, isConfigured } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo = location.state?.from || "/dashboard";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    if (!isConfigured) {
      setError("Sign-in isn't configured yet. Add Supabase credentials to enable accounts.");
      return;
    }
    if (!email.trim()) {
      setError("Please enter your email address.");
      return;
    }
    if (!isValidEmail(email)) {
      setError("Please enter a valid email address.");
      return;
    }
    if (!password) {
      setError("Please enter your password.");
      return;
    }

    setLoading(true);
    const { error: signInError } = await signIn(email.trim(), password);
    setLoading(false);

    if (signInError) {
      setError(mapAuthError(signInError, { context: "login" }));
      return;
    }

    // Session is live; AuthContext picks it up via onAuthStateChange.
    navigate(redirectTo, { replace: true });
  };

  return (
    <div className="login">
      <div className="login__panel">
        <Link to="/" className="login__brand">
          <span className="login__brand-mark"><BrandMark className="brand-mark__img" /></span>
          Next<span>Tech</span> Daily
        </Link>

        <h1 className="login__title">Your news, without the noise.</h1>
        <p className="login__lede">
          Sign in to save stories and personalize your experience. Reading is
          always free — no account required.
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

          <label className="login__field">
            <span>Password</span>
            <div className="login__password">
              <input
                type={showPassword ? "text" : "password"}
                name="password"
                autoComplete="current-password"
                placeholder="Your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={loading}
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

          <div className="login__row">
            <Link to="/forgot-password" className="login__forgot">Forgot password?</Link>
          </div>

          {error && (
            <p className="login__notice login__notice--error" role="alert">{error}</p>
          )}

          <button type="submit" className="btn btn-primary btn-block btn-lg" disabled={loading}>
            {loading ? "Signing in…" : "Sign in"}
          </button>

          <p className="login__create">
            New to NextTechDaily?{" "}
            <Link to="/signup" className="login__create-link">Create account</Link>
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
