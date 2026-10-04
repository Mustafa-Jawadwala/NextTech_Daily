import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

/**
 * Wraps a route that requires a signed-in user (bookmarks, profile, settings).
 * Public news/market pages are NOT wrapped — the site stays readable without
 * an account. While the initial session is still restoring we show a neutral
 * checking state rather than bouncing to /login (which would flash on refresh
 * for an already-signed-in user). When there is genuinely no user we redirect
 * to /login, remembering where they were trying to go so login can send them
 * back.
 */
export default function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="route-guard">
        <span className="route-guard__spinner" aria-hidden="true" />
        <p>Checking your session…</p>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  return children;
}
