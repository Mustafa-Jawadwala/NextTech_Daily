import { useState } from "react";
import { Link } from "react-router-dom";
import Icon from "../components/Icon";
import BrandMark from "../components/BrandMark";

/**
 * Login — Editorial Light authentication page.
 *
 * This is a real UI, but there is NO authentication backend yet, so it must
 * never fake a successful sign-in: on submit it does not call an API, set a
 * session, or store credentials. It shows an honest "not available yet"
 * notice instead. The page also makes clear that reading NextTechDaily never
 * requires an account (a prominent "Continue reading without an account"
 * route back to the public product).
 *
 * When a real auth API exists, wire it into handleSubmit (the loading/error
 * states below are already structured for it).
 */
export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [notice, setNotice] = useState(null);

  const handleSubmit = (e) => {
    e.preventDefault();
    // No authentication backend exists yet. Do NOT claim success, create a
    // session, or store anything — report the honest status.
    setNotice({
      type: "info",
      text: "Account sign-in isn't available yet. NextTechDaily is free to read without an account — accounts and saved stories are coming soon.",
    });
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
            <span className="login__muted">Forgot password?</span>
          </div>

          {notice && (
            <p className={`login__notice login__notice--${notice.type}`} role="status">
              {notice.text}
            </p>
          )}

          <button type="submit" className="btn btn-primary btn-block btn-lg">
            Sign in
          </button>

          <p className="login__create">
            New to NextTechDaily?{" "}
            <span className="login__create-soon">Create account — coming soon</span>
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
