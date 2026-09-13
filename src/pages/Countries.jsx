import { Link } from "react-router-dom";
import AppLayout from "../components/AppLayout";
import { COUNTRIES } from "../data/mockData";
import { countryFlag } from "../lib/utils";
import { useNewsFeed } from "../hooks/useNewsFeed";

const CHAT_INTRO = [{ from: "ai", text: "Want coverage focused on one region? Pick a country and I'll filter it for you." }];

export default function Countries() {
  const { articles } = useNewsFeed();

  return (
    <AppLayout title="Countries" subtitle="Browse by region" chatIntro={CHAT_INTRO}>
      <div className="dashboard-content page-enter">
        <div className="tile-grid">
          {COUNTRIES.map((country) => {
            const count = articles.filter((a) => a.country === country.code).length;
            return (
              <Link to={`/news?country=${country.code}`} className="browse-tile glass-panel" key={country.code}>
                <span className="browse-tile__flag">{countryFlag(country.code)}</span>
                <div>
                  <h3>{country.label}</h3>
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
