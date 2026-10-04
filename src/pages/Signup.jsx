import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import Icon from "../components/Icon";
import BrandMark from "../components/BrandMark";
import { useAuth } from "../context/AuthContext";
import { isValidEmail, validatePassword, PASSWORD_MIN_LENGTH } from "../lib/authValidation";
import { mapAuthError } from "../lib/authErrors";
import PasswordRequirements from "../components/PasswordRequirements";

/**
 * Signup — Editorial Light account creation, reusing the same .login styles as
 * the sign-in page (no separate design system). Email + password + confirm
 * only; no social providers in this phase.
 *
 * Honesty: we never claim the account is verified. If the Supabase project has
 * email confirmation ON, signUp() returns a user with no session — we show a
 * "check your email" state instead of pretending they're signed in. If
 * confirmation is OFF, a session is returned and onAuthStateChange (AuthContext)
 * signs them in; we then route to the dashboard.
 */
export default function Signup() {
  const { signUp, isConfigured } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [checkEmail, setCheckEmail] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    if (!isConfigured) {
      setError("Sign-up isn't configured yet. Add Supabase credentials to enable accounts.");
      return;
    }
    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      setError("Please enter your name (at least 2 characters).");
      return;
    }
    if (trimmedName.length > 60) {
      setError("Please enter a name shorter than 60 characters.");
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
    if (!validatePassword(password).valid) {
      setError("Password does not meet the required requirements.");
      return;
    }
    if (password !== confirm) {
      setError("Passwords don't match.");
      return;
    }

    setLoading(true);
    const { data, error: signUpError } = await signUp(email.trim(), password, trimmedName);
    setLoading(false);

    if (signUpError) {
      setError(mapAuthError(signUpError, { context: "signup" }));
      return;
    }

    // Email confirmation ON → user exists but no active session yet.
    if (data?.user && !data.session) {
      setCheckEmail(true);
      return;
    }

    // Confirmation OFF → session is live; AuthContext picks it up. Go to app.
    navigate("/dashboard", { replace: true });
  };

  if (checkEmail) {
    return (
      <div className="login">
        <div className="login__panel">
          <Link to="/" className="login__brand">
            <span className="login__brand-mark"><BrandMark className="brand-mark__img" /></span>
            Next<span>Tech</span> Daily
          </Link>
          <h1 className="login__title">Check your email</h1>
          <p className="login__lede">
            We sent a confirmation link to <strong>{email.trim()}</strong>. Click it to
            finish creating your account, then come back and sign in.
          </p>
          <div className="login__divider" />
          <Link to="/login" className="btn btn-primary btn-block btn-lg">Back to sign in</Link>
          <Link to="/dashboard" className="login__continue">
            <Icon name="arrow-left" /> Continue reading without an account
          </Link>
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

        <h1 className="login__title">Create your account.</h1>
        <p className="login__lede">
          Save stories and personalize your experience. Reading is always free —
          an account just makes it yours.
        </p>

        <form className="login__form" onSubmit={handleSubmit} noValidate>
          <label className="login__field">
            <span>Name</span>
            <input
              type="text"
              name="name"
              autoComplete="name"
              placeholder="Your name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={loading}
            />
          </label>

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
                name="new-password"
                autoComplete="new-password"
                placeholder={`At least ${PASSWORD_MIN_LENGTH} characters`}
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

          <PasswordRequirements password={password} />

          <label className="login__field">
            <span>Confirm password</span>
            <input
              type={showPassword ? "text" : "password"}
              name="confirm-password"
              autoComplete="new-password"
              placeholder="Re-enter your password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              disabled={loading}
            />
          </label>

          {error && (
            <p className="login__notice login__notice--error" role="alert">{error}</p>
          )}

          <button type="submit" className="btn btn-primary btn-block btn-lg" disabled={loading}>
            {loading ? "Creating account…" : "Create account"}
          </button>

          <p className="login__create">
            Already have an account?{" "}
            <Link to="/login" className="login__create-link">Sign in</Link>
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
