import { NewsData } from "../data/newsData";
import { timeAgo } from "../lib/utils";

export default function WireTicker({ label = "Live wire" }) {
  const articles = NewsData.all();
  // Duplicate once so the CSS translateX(-50%) animation loops seamlessly.
  const items = [...articles, ...articles];

  return (
    <div className="ticker">
      <span className="ticker__label">
        <span className="ticker__dot" /> {label}
      </span>
      <div className="ticker__track">
        {items.map((article, i) => (
          <span className="ticker__item" key={`${article.id}-${i}`}>
            <time>
              {NewsData.countryLabel(article.country).toUpperCase()} · {timeAgo(article.publishedAt)}
            </time>
            <strong>{article.title}</strong>
          </span>
        ))}
      </div>
    </div>
  );
}
