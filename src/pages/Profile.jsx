import { Link } from "react-router-dom";
import AppLayout from "../components/AppLayout";
import NewsCard from "../components/NewsCard";
import Icon from "../components/Icon";
import { useBookmarks } from "../context/BookmarksContext";
import { useNewsFeed } from "../hooks/useNewsFeed";

const CHAT_INTRO = [
  { from: "ai", text: "Want a summary of everything you've saved this week?" },
];

export default function Profile() {
  const { bookmarks } = useBookmarks();
  const { articles } = useNewsFeed();
  const savedArticles = articles.filter((a) => bookmarks.includes(a.id));

  return (
    <AppLayout title="Profile" subtitle="Your account" chatIntro={CHAT_INTRO}>
      <div className="profile-content page-enter">
        <div className="profile-header glass-panel">
          <span className="profile-header__avatar">
            <Icon name="user" />
          </span>
          <div className="profile-header__info">
            <h1>Your account</h1>
            <span>Sign in to personalize NextTechDaily</span>
            <div className="profile-header__plan">
              <Link to="/login" className="btn btn-primary btn-sm">Sign in</Link>
            </div>
          </div>
        </div>

        <div className="profile-stats">
          <div className="profile-stat glass-panel">
            <b>{savedArticles.length}</b>
            <span>Saved articles</span>
          </div>
          <div className="profile-stat glass-panel">
            <b>8</b>
            <span>Categories followed</span>
          </div>
          <div className="profile-stat glass-panel">
            <b>24</b>
            <span>Days active</span>
          </div>
        </div>

        <div className="profile-section-head">
          <h2>Saved articles</h2>
        </div>

        {savedArticles.length > 0 ? (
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
