import { Link, useParams } from "react-router-dom";
import AppLayout from "../components/AppLayout";
import CategoryFeedView from "../components/CategoryFeedView";
import { categoryById, categorySubtitle, categoryTitle } from "../lib/categoryFeed";

/** /categories/:id — opens straight into that category's own feed. */
export default function CategoryNews() {
  const { id } = useParams();
  const cat = categoryById(id);

  if (!cat) {
    return (
      <AppLayout title="Categories" subtitle="Browse by topic">
        <div className="dashboard-content page-enter">
          <div className="state-empty">
            <h2 className="state-empty__title">Category not found</h2>
            <p>That category doesn't exist.</p>
            <Link to="/categories" className="btn btn-primary">Browse categories</Link>
          </div>
        </div>
      </AppLayout>
    );
  }

  return (
    <CategoryFeedView
      key={cat.id}
      categories={[cat.id]}
      eyebrow={cat.label}
      title={categoryTitle(cat.id)}
      subtitle={categorySubtitle(cat.id)}
      layoutTitle={cat.label}
      layoutSubtitle="Browse by topic"
    />
  );
}
