import { CATEGORIES, COUNTRIES, ARTICLES, ARTICLE_CONTENT } from "./mockData";

export const NewsData = {
  all: () => ARTICLES,
  byId: (id) => ARTICLES.find((a) => a.id === id),
  byCategory: (categoryId) => ARTICLES.filter((a) => a.category === categoryId),
  byCountry: (countryCode) => ARTICLES.filter((a) => a.country === countryCode),
  trending: () => ARTICLES.filter((a) => a.trending),
  categoryLabel: (id) => CATEGORIES.find((c) => c.id === id)?.label || id,
  countryLabel: (code) => COUNTRIES.find((c) => c.code === code)?.label || code,
  categoryIcon: (id) => CATEGORIES.find((c) => c.id === id)?.icon || "tag",
  bodyFor: (id) => ARTICLE_CONTENT[id] || [],
  // Takes the current (live) article list explicitly rather than reading
  // the mock ARTICLES array, so "related stories" for a real backend
  // article is drawn from other real articles, not mock ones.
  related: (article, articles, limit = 3) =>
    articles.filter((a) => a.category === article.category && a.id !== article.id).slice(0, limit),
};

export const SENTIMENT_ICON = {
  positive: "trending-up",
  negative: "trending-down",
  neutral: "minus",
};
