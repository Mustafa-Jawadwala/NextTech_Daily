import { useState } from "react";
import { useNavigate } from "react-router-dom";
import AppLayout from "../components/AppLayout";
import Toggle from "../components/Toggle";
import { useTheme } from "../context/ThemeContext";
import { useBookmarks } from "../context/BookmarksContext";
import { useToast } from "../context/ToastContext";

const CHAT_INTRO = [{ from: "ai", text: "Need help finding a setting? Just ask." }];

export default function Settings() {
  const { theme, toggleTheme } = useTheme();
  const { bookmarks, toggle } = useBookmarks();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [notifications, setNotifications] = useState({
    dailyDigest: true,
    breakingNews: true,
    weeklySummary: false,
  });

  const updateNotification = (key, value) => {
    setNotifications((prev) => ({ ...prev, [key]: value }));
  };

  const clearBookmarks = () => {
    bookmarks.forEach((id) => toggle(id));
    showToast("All bookmarks cleared", "success");
  };

  return (
    <AppLayout title="Settings" subtitle="Manage your account" chatIntro={CHAT_INTRO}>
      <div className="settings-content page-enter">
        <div className="settings-section glass-panel">
          <h2>Account</h2>
          <div className="settings-field">
            <label>Name</label>
            <input type="text" defaultValue="Alex Morgan" disabled />
          </div>
          <div className="settings-field">
            <label>Email</label>
            <input type="email" defaultValue="alex@newsmind.ai" disabled />
          </div>
          <div className="settings-row">
            <div>
              <div className="settings-row__label">Free plan</div>
              <div className="settings-row__desc">Upgrade for unlimited AI summaries and fact-checks</div>
            </div>
            <button className="btn btn-primary btn-sm">Upgrade</button>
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

        <div className="settings-section glass-panel">
          <h2>Notifications</h2>
          <div className="settings-row">
            <div>
              <div className="settings-row__label">Daily digest email</div>
              <div className="settings-row__desc">A 7-story morning briefing every day</div>
            </div>
            <Toggle
              checked={notifications.dailyDigest}
              onChange={(v) => updateNotification("dailyDigest", v)}
              label="Daily digest email"
            />
          </div>
          <div className="settings-row">
            <div>
              <div className="settings-row__label">Breaking news alerts</div>
              <div className="settings-row__desc">Get notified for major developing stories</div>
            </div>
            <Toggle
              checked={notifications.breakingNews}
              onChange={(v) => updateNotification("breakingNews", v)}
              label="Breaking news alerts"
            />
          </div>
          <div className="settings-row">
            <div>
              <div className="settings-row__label">Weekly summary</div>
              <div className="settings-row__desc">A roundup of what you read each week</div>
            </div>
            <Toggle
              checked={notifications.weeklySummary}
              onChange={(v) => updateNotification("weeklySummary", v)}
              label="Weekly summary"
            />
          </div>
        </div>

        <div className="settings-section glass-panel settings-danger">
          <h2>Data</h2>
          <div className="settings-row">
            <div>
              <div className="settings-row__label">Clear all bookmarks</div>
              <div className="settings-row__desc">{bookmarks.length} article{bookmarks.length === 1 ? "" : "s"} saved</div>
            </div>
            <button className="btn btn-ghost btn-sm" onClick={clearBookmarks} disabled={bookmarks.length === 0}>
              Clear
            </button>
          </div>
          <div className="settings-row">
            <div>
              <div className="settings-row__label">Log out</div>
              <div className="settings-row__desc">End your session on this device</div>
            </div>
            <button className="btn btn-ghost btn-sm" onClick={() => navigate("/")}>
              Log out
            </button>
          </div>
        </div>
      </div>
    </AppLayout>
  );
}
