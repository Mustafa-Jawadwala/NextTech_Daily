import { CATEGORIES, COUNTRIES, ARTICLES, ARTICLE_CONTENT } from "./mockData";
import { selectRelatedStories } from "../lib/relatedStories";

export const NewsData = {
  all: () => ARTICLES,
  byId: (id) => ARTICLES.find((a) => a.id === id),
  byCategory: (categoryId) => ARTICLES.filter((a) => a.category === categoryId),
  byCountry: (countryCode) => ARTICLES.filter((a) => a.country === countryCode),
  trending: () => ARTICLES.filter((a) => a.trending),
  categoryLabel: (id) => CATEGORIES.find((c) => c.id === id)?.label || (id === "uncategorized" ? "Uncategorized" : id),
  countryLabel: (code) => COUNTRIES.find((c) => c.code === code)?.label || code,
  categoryIcon: (id) => CATEGORIES.find((c) => c.id === id)?.icon || "tag",
  bodyFor: (id) => ARTICLE_CONTENT[id] || [],
  // Takes the current (live) article list explicitly rather than reading
  // the mock ARTICLES array, so "related stories" for a real backend
  // article is drawn from other real articles, not mock ones.
  // Relevance-ranked (shared entities/keywords + category), never "latest N";
  // returns fewer than `limit` — or none — rather than filling with filler.
  related: (article, articles, limit = 3) => selectRelatedStories(article, articles, limit),
};

export const SENTIMENT_ICON = {
  positive: "trending-up",
  negative: "trending-down",
  neutral: "minus",
};
