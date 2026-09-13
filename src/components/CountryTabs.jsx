import { COUNTRIES } from "../data/mockData";

const TABS = [{ code: "all", label: "All" }, ...COUNTRIES];

export default function CountryTabs({ active, onChange }) {
  return (
    <div className="category-tabs dashboard-tabs">
      {TABS.map((tab) => (
        <button
          key={tab.code}
          className={`category-tab ${tab.code === active ? "is-active" : ""}`}
          onClick={() => onChange(tab.code)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
