import AppLayout from "../components/AppLayout";
import NewsCard from "../components/NewsCard";
import Icon from "../components/Icon";
import { useBookmarks } from "../context/BookmarksContext";
import { useNewsFeed } from "../hooks/useNewsFeed";

const CHAT_INTRO = [{ from: "ai", text: "Want a quick recap of everything you've saved this week?" }];

export default function Bookmarks() {
  const { bookmarks } = useBookmarks();
  const { articles } = useNewsFeed();
  const savedArticles = articles.filter((a) => bookmarks.includes(a.id));

  return (
    <AppLayout title="Bookmarks" subtitle={`${savedArticles.length} saved`} chatIntro={CHAT_INTRO}>
      <div className="dashboard-content page-enter">
        {savedArticles.length > 0 ? (
          <div className="dashboard-feed__grid feed-grid--wide">
            {savedArticles.map((article) => (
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
