import Icon from "./Icon";
import { CATEGORIES } from "../data/mockData";

const TABS = [{ id: "all", label: "All", icon: "layout-grid" }, ...CATEGORIES];

export default function CategoryTabs({ active, onChange }) {
  return (
    <div className="category-tabs dashboard-tabs">
      {TABS.map((tab) => (
        <button
          key={tab.id}
          className={`category-tab ${tab.id === active ? "is-active" : ""}`}
          onClick={() => onChange(tab.id)}
        >
          <Icon name={tab.icon} /> {tab.label}
        </button>
      ))}
    </div>
  );
}
