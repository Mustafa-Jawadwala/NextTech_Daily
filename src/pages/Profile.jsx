import { Link } from "react-router-dom";
import AppLayout from "../components/AppLayout";
import NewsCard from "../components/NewsCard";
import Icon from "../components/Icon";
import { useBookmarks } from "../context/BookmarksContext";
import { useAuth } from "../context/AuthContext";
import { useBookmarkedArticles } from "../hooks/useBookmarkedArticles";
import { displayNameFromUser } from "../lib/userDisplay";

const CHAT_INTRO = [
  { from: "ai", text: "Want a summary of everything you've saved this week?" },
];

// "Member since" — a real, honest value from the Supabase Auth user's
// created_at. Formatted as "Month YYYY"; degrades to "—" if the timestamp
// isn't present (never a fabricated date).
function memberSince(user) {
  const raw = user?.created_at;
  if (!raw) return "—";
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString(undefined, { month: "short", year: "numeric" });
}

// Real verified/unverified status from Supabase Auth. email_confirmed_at (or
// the older confirmed_at) is set once the address is verified.
function isEmailVerified(user) {
  return Boolean(user?.email_confirmed_at || user?.confirmed_at);
}

export default function Profile() {
  const { user } = useAuth();
  const { bookmarks } = useBookmarks();
  // Real saved-article list: resolve the saved ids against the whole stored
  // dataset (not just the newest-N feed snapshot), so aged-out bookmarks still
  // appear and the count matches what's actually saved.
  const { articles: savedArticles, isLoading } = useBookmarkedArticles(bookmarks);

  const name = displayNameFromUser(user, "Your account");
  const verified = isEmailVerified(user);

  return (
    <AppLayout title="Profile" subtitle="Your account" chatIntro={CHAT_INTRO}>
      <div className="profile-content page-enter">
        <div className="profile-header glass-panel">
          <span className="profile-header__avatar">
            <Icon name="user" />
          </span>
          <div className="profile-header__info">
            <h1>{name}</h1>
            <span>{user?.email || "Signed in"}</span>
          </div>
        </div>

        <div className="profile-stats">
          <div className="profile-stat glass-panel">
            <b>{bookmarks.length}</b>
            <span>Saved articles</span>
          </div>
          <div className="profile-stat glass-panel">
            <b>{memberSince(user)}</b>
            <span>Member since</span>
          </div>
          <div className="profile-stat glass-panel">
            <b>{verified ? "Verified" : "Unverified"}</b>
            <span>Email status</span>
          </div>
        </div>

        <div className="profile-section-head">
          <h2>Saved articles</h2>
          <Link to="/bookmarks" className="btn btn-ghost btn-sm">View all</Link>
        </div>

        {isLoading ? (
          <div className="profile-empty glass-panel">
            <Icon name="loader" />
            <p>Loading your saved articles…</p>
          </div>
        ) : savedArticles.length > 0 ? (
          <div className="profile-saved-grid">
            {savedArticles.map((article) => (
              <NewsCard article={article} compact key={article.id} />
            ))}
          </div>
        ) : (
          <div className="profile-empty glass-panel">
            <Icon name="bookmark" />
            <p>Articles you bookmark from the feed will show up here.</p>
          </div>
        )}
      </div>
    </AppLayout>
  );
}
