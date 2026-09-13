import { Link } from "react-router-dom";
import AppLayout from "../components/AppLayout";
import Icon from "../components/Icon";
import { CATEGORIES } from "../data/mockData";
import { useNewsFeed } from "../hooks/useNewsFeed";

const CHAT_INTRO = [{ from: "ai", text: "Pick a category and I'll keep you posted on what's new there." }];

export default function Categories() {
  const { articles } = useNewsFeed();

  return (
    <AppLayout title="Categories" subtitle="Browse by topic" chatIntro={CHAT_INTRO}>
      <div className="dashboard-content page-enter">
        <div className="tile-grid">
          {CATEGORIES.map((cat) => {
            const count = articles.filter((a) => a.category === cat.id).length;
            return (
              <Link to={`/dashboard?category=${cat.id}`} className="browse-tile glass-panel" key={cat.id}>
                <span className="browse-tile__icon">
                  <Icon name={cat.icon} />
                </span>
                <div>
                  <h3>{cat.label}</h3>
                  <span>{count} {count === 1 ? "story" : "stories"}</span>
                </div>
              </Link>
            );
          })}
        </div>
      </div>
    </AppLayout>
  );
}
