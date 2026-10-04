import { Link } from "react-router-dom";
import AppLayout from "../components/AppLayout";
import Icon from "../components/Icon";
import { CATEGORIES } from "../data/mockData";
import { useCategoryCounts } from "../hooks/useCategoryCounts";

const CHAT_INTRO = [{ from: "ai", text: "Pick a category and I'll keep you posted on what's new there." }];

export default function Categories() {
  // REAL stored totals per category (/api/categories) — the same stored
  // `category` field the category feeds filter on. Not derived from whatever
  // happens to be loaded in the browser.
  const { counts, isLoading, error } = useCategoryCounts();
  const ready = !isLoading && !error;

  return (
    <AppLayout title="Categories" subtitle="Browse by topic" chatIntro={CHAT_INTRO}>
      <div className="dashboard-content page-enter">
        <div className="tile-grid">
          {CATEGORIES.map((cat) => {
            const count = counts[cat.id] ?? 0;
            return (
              <Link to={`/categories/${cat.id}`} className="browse-tile glass-panel" key={cat.id}>
                <span className="browse-tile__icon">
                  <Icon name={cat.icon} />
                </span>
                <div>
                  <h3>{cat.label}</h3>
                  <span>{ready ? `${count} ${count === 1 ? "story" : "stories"}` : "—"}</span>
                </div>
              </Link>
            );
          })}
        </div>
      </div>
    </AppLayout>
  );
}
