import Icon from "./Icon";
import { NewsData } from "../data/newsData";
import { getTopicsInFocus } from "../lib/utils";

/**
 * "Topics in Focus" — replaces the old (permanently empty) Trending Topics
 * card. It surfaces which categories the current feed is weighted toward,
 * using a deterministic frequency tally of REAL article categories
 * (getTopicsInFocus in lib/utils.js). These are honest counts — NOT
 * popularity, velocity, views, or engagement, none of which exist in the
 * data.
 *
 * Selecting a topic filters the Latest News feed in place (via onSelect,
 * the same setter CategoryTabs drives) rather than navigating away.
 *
 * If the feed is too small or too uniform for a frequency ranking to mean
 * anything (fewer than a handful of stories, or only one category present),
 * the module removes itself entirely rather than showing a hollow "ranking".
 */

const MIN_ARTICLES = 4; // below this a frequency ranking isn't meaningful
const MIN_TOPICS = 2; // a single-category feed has nothing to rank

export default function TopicsInFocus({ articles, onSelect }) {
  const topics = getTopicsInFocus(articles);

  if (!Array.isArray(articles) || articles.length < MIN_ARTICLES || topics.length < MIN_TOPICS) {
    return null;
  }

  return (
    <div className="rail-card topics-focus">
      <h3><Icon name="hash" /> Topics in Focus</h3>
      <div className="topics-focus__list">
        {topics.map((t) => (
          <button
            type="button"
            key={t.category}
            className="topics-focus__item"
            onClick={() => onSelect?.(t.category)}
          >
            <span className="topics-focus__name">
              <Icon name={NewsData.categoryIcon(t.category)} />
              {NewsData.categoryLabel(t.category)}
            </span>
            <span className="topics-focus__count">{t.count}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
