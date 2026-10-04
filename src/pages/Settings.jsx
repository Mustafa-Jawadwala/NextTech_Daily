import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import AppLayout from "../components/AppLayout";
import Icon from "../components/Icon";
import Toggle from "../components/Toggle";
import { useTheme } from "../context/ThemeContext";
import { useBookmarks } from "../context/BookmarksContext";
import { useToast } from "../context/ToastContext";
import { useAuth } from "../context/AuthContext";
import { useNotificationPreferences } from "../hooks/useNotificationPreferences";
import { displayNameFromUser } from "../lib/userDisplay";
import { supabase } from "../lib/supabaseClient";
import { validatePassword, PASSWORD_MIN_LENGTH } from "../lib/authValidation";
import { mapAuthError } from "../lib/authErrors";
import PasswordRequirements from "../components/PasswordRequirements";

const CHAT_INTRO = [{ from: "ai", text: "Need help finding a setting? Just ask." }];

export default function Settings() {
  const { theme, toggleTheme } = useTheme();
  const { bookmarks, toggle } = useBookmarks();
  const { showToast } = useToast();
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const { prefs, loading: prefsLoading, error: prefsError, configured, update } =
    useNotificationPreferences();

  // Deep-link target for the navbar bell ("Manage preferences" -> #notifications).
  const notifRef = useRef(null);
  useEffect(() => {
    if (typeof window !== "undefined" && window.location.hash === "#notifications" && notifRef.current) {
      notifRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    // Re-run once prefs finish loading so the section has its real height.
  }, [prefsLoading]);

  const handleLogout = async () => {
    // Real logout: clear the Supabase session, then land on the public home.
    await signOut();
    navigate("/", { replace: true });
  };

  const clearBookmarks = () => {
    bookmarks.forEach((id) => toggle(id));
    showToast("All bookmarks cleared", "success");
  };

  const onPref = async (key, value) => {
    const saved = await update(key, value);
    if (!saved) showToast("Couldn't save that preference. Please try again.", "error");
  };

  // ---- Change password (Supabase Auth) ----
  // The password is verified and updated through Supabase Auth only. It is
  // never logged, never stored by us, and never sent to Express/MongoDB.
  const [pw, setPw] = useState({ current: "", next: "", confirm: "" });
  const [show, setShow] = useState({ current: false, next: false, confirm: false });
  const [pwError, setPwError] = useState("");
  const [pwSaving, setPwSaving] = useState(false);

  const setField = (k, v) => setPw((prev) => ({ ...prev, [k]: v }));
  const toggleShow = (k) => setShow((prev) => ({ ...prev, [k]: !prev[k] }));

  const changePassword = async (e) => {
    e.preventDefault();
    setPwError("");

    if (!supabase || !user?.email) {
      setPwError("Password changes aren't available right now.");
      return;
    }
    if (!validatePassword(pw.next).valid) {
      setPwError("Password does not meet the required requirements.");
      return;
    }
    if (pw.next !== pw.confirm) {
      setPwError("New password and confirmation don't match.");
      return;
    }
    if (pw.next === pw.current) {
      setPwError("New password must be different from your current password.");
      return;
    }

    setPwSaving(true);
    try {
      // Verify the CURRENT password by re-authenticating before allowing a
      // change — Supabase's updateUser alone doesn't re-check the old password.
      const { error: reauthErr } = await supabase.auth.signInWithPassword({
        email: user.email,
        password: pw.current,
      });
      if (reauthErr) {
        setPwError("Your current password is incorrect.");
        return;
      }
      const { error: updateErr } = await supabase.auth.updateUser({ password: pw.next });
      if (updateErr) throw updateErr;
      setPw({ current: "", next: "", confirm: "" });
      showToast("Password updated", "success");
    } catch (err) {
      setPwError(mapAuthError(err, { context: "change-password" }));
    } finally {
      setPwSaving(false);
    }
  };

  const canChangePw = Boolean(supabase && user?.email);
  const accountName = user ? displayNameFromUser(user) : "";

  return (
    <AppLayout title="Settings" subtitle="Manage your account" chatIntro={CHAT_INTRO}>
      <div className="settings-content page-enter">
        <div className="settings-section glass-panel">
          <h2>Account</h2>
          <div className="settings-row">
            <div>
              <div className="settings-row__label">{accountName || "Your account"}</div>
              <div className="settings-row__desc">{user?.email || "Signed in"}</div>
            </div>
            <button className="btn btn-ghost btn-sm" onClick={handleLogout}>Log out</button>
          </div>
        </div>

        <div className="settings-section glass-panel">
          <h2>Appearance</h2>
          <div className="settings-row">
            <div>
              <div className="settings-row__label">Dark mode</div>
              <div className="settings-row__desc">Switch between light and dark theme</div>
            </div>
            <Toggle checked={theme === "dark"} onChange={toggleTheme} label="Dark mode" />
          </div>
        </div>
        <div className="settings-section glass-panel" id="notifications" ref={notifRef}>
          <h2>Notifications</h2>
          <p className="settings-section__note">
            Choose the topics you care about. These are saved to your account as
            preferences — NextTech Daily doesn't send messages yet, so there are
            no alerts or unread counts.
          </p>
          {prefsError && (
            <p className="settings-section__error">
              We couldn't sync your preferences just now. Changes may not be saved.
            </p>
          )}
          <div className="settings-row">
            <div>
              <div className="settings-row__label">News updates</div>
              <div className="settings-row__desc">Top technology and world stories</div>
            </div>
            <Toggle
              checked={prefs.news_updates}
              onChange={(v) => onPref("news_updates", v)}
              label="News updates"
              disabled={!configured || prefsLoading}
            />
          </div>
          <div className="settings-row">
            <div>
              <div className="settings-row__label">Market updates</div>
              <div className="settings-row__desc">Indian market movements and coverage</div>
            </div>
            <Toggle
              checked={prefs.market_updates}
              onChange={(v) => onPref("market_updates", v)}
              label="Market updates"
              disabled={!configured || prefsLoading}
            />
          </div>
          <div className="settings-row">
            <div>
              <div className="settings-row__label">Product updates</div>
              <div className="settings-row__desc">New features and improvements to NextTech Daily</div>
            </div>
            <Toggle
              checked={prefs.product_updates}
              onChange={(v) => onPref("product_updates", v)}
              label="Product updates"
              disabled={!configured || prefsLoading}
            />
          </div>
        </div>
        <div className="settings-section glass-panel">
          <h2>Change password</h2>
          {canChangePw ? (
            <form className="password-form" onSubmit={changePassword} noValidate>
              <p className="settings-section__note">
                Your password is verified and updated securely through your
                account provider. We never see, log, or store it.
              </p>

              <label className="password-field">
                <span className="password-field__label">Current password</span>
                <div className="password-field__input">
                  <input
                    type={show.current ? "text" : "password"}
                    value={pw.current}
                    onChange={(e) => setField("current", e.target.value)}
                    autoComplete="current-password"
                    placeholder="Enter current password"
                  />
                  <button
                    type="button"
                    className="password-field__toggle"
                    onClick={() => toggleShow("current")}
                    aria-label={show.current ? "Hide current password" : "Show current password"}
                  >
                    <Icon name={show.current ? "eye-off" : "eye"} />
                  </button>
                </div>
              </label>

              <label className="password-field">
                <span className="password-field__label">New password</span>
                <div className="password-field__input">
                  <input
                    type={show.next ? "text" : "password"}
                    value={pw.next}
                    onChange={(e) => setField("next", e.target.value)}
                    autoComplete="new-password"
                    placeholder={`At least ${PASSWORD_MIN_LENGTH} characters`}
                  />
                  <button
                    type="button"
                    className="password-field__toggle"
                    onClick={() => toggleShow("next")}
                    aria-label={show.next ? "Hide new password" : "Show new password"}
                  >
                    <Icon name={show.next ? "eye-off" : "eye"} />
                  </button>
                </div>
              </label>

              <PasswordRequirements password={pw.next} />

              <label className="password-field">
                <span className="password-field__label">Confirm new password</span>
                <div className="password-field__input">
                  <input
                    type={show.confirm ? "text" : "password"}
                    value={pw.confirm}
                    onChange={(e) => setField("confirm", e.target.value)}
                    autoComplete="new-password"
                    placeholder="Re-enter new password"
                  />
                  <button
                    type="button"
                    className="password-field__toggle"
                    onClick={() => toggleShow("confirm")}
                    aria-label={show.confirm ? "Hide confirmation" : "Show confirmation"}
                  >
                    <Icon name={show.confirm ? "eye-off" : "eye"} />
                  </button>
                </div>
              </label>

              {pwError && <p className="settings-section__error">{pwError}</p>}

              <div className="password-form__actions">
                <button type="submit" className="btn btn-primary btn-sm" disabled={pwSaving}>
                  {pwSaving ? "Updating…" : "Update password"}
                </button>
              </div>
            </form>
          ) : (
            <p className="settings-section__note">
              Password changes aren't available right now.
            </p>
          )}
        </div>

        <div className="settings-section glass-panel">
          <h2>Data</h2>
          <div className="settings-row">
            <div>
              <div className="settings-row__label">Saved articles</div>
              <div className="settings-row__desc">
                {bookmarks.length > 0
                  ? `${bookmarks.length} saved ${bookmarks.length === 1 ? "article" : "articles"}`
                  : "You haven't saved any articles yet"}
              </div>
            </div>
            <button
              className="btn btn-ghost btn-sm"
              onClick={clearBookmarks}
              disabled={bookmarks.length === 0}
            >
              Clear all
            </button>
          </div>
        </div>
      </div>
    </AppLayout>
  );
}
