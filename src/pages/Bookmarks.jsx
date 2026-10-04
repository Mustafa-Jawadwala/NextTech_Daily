import AppLayout from "../components/AppLayout";
import NewsCard from "../components/NewsCard";
import Icon from "../components/Icon";
import { useBookmarks } from "../context/BookmarksContext";
import { useBookmarkedArticles } from "../hooks/useBookmarkedArticles";

const CHAT_INTRO = [{ from: "ai", text: "Want a quick recap of everything you've saved this week?" }];

export default function Bookmarks() {
  const { bookmarks, loading } = useBookmarks();
  // Hydrate the saved ids into full articles in ONE batched backend request.
  // Bookmarks can reference stories that have aged out of the newest-N feed,
  // so we resolve them directly rather than filtering the loaded feed.
  const { articles, isLoading, error } = useBookmarkedArticles(bookmarks);

  const busy = loading || isLoading;
  const subtitle = busy ? "Loading…" : `${articles.length} saved`;

  return (
    <AppLayout title="Bookmarks" subtitle={subtitle} chatIntro={CHAT_INTRO}>
      <div className="dashboard-content page-enter">
        {busy ? (
          <div className="profile-empty glass-panel">
            <Icon name="loader" />
            <p>Loading your saved stories…</p>
          </div>
        ) : error ? (
          <div className="profile-empty glass-panel">
            <Icon name="triangle-alert" />
            <p>We couldn't load your saved stories right now. Please try again shortly.</p>
          </div>
        ) : articles.length > 0 ? (
          <div className="dashboard-feed__grid feed-grid--wide">
            {articles.map((article) => (
              <NewsCard article={article} key={article.id} />
            ))}
          </div>
        ) : (
          <div className="profile-empty glass-panel">
            <Icon name="bookmark" />
            <p>Nothing saved yet. Tap the bookmark icon on any story to keep it here.</p>
          </div>
        )}
      </div>
    </AppLayout>
  );
}
