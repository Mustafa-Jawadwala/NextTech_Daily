/**
 * NextTech Daily — Client-side assistant reply logic
 * Matches the user's question against the current article set to produce
 * a grounded-feeling response, the same pattern used for the per-article
 * "Ask AI" thread on NewsDetails, generalized across the whole feed.
 * Entirely client-side — no backend call.
 */
import { CATEGORIES, COUNTRIES } from "../data/mockData";
import { NewsData } from "../data/newsData";

function findCategoryMatch(question) {
  const q = question.toLowerCase();
  return CATEGORIES.find((c) => q.includes(c.label.toLowerCase()) || q.includes(c.id));
}

function findCountryMatch(question) {
  const q = question.toLowerCase();
  return COUNTRIES.find((c) => q.includes(c.label.toLowerCase()));
}

export function buildAssistantReply(question, articles) {
  const q = question.toLowerCase();
  const sorted = [...articles].sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt));

  if (q.includes("trending") || q.includes("popular")) {
    const trending = articles.filter((a) => a.trending).slice(0, 3);
    if (trending.length === 0) return "Nothing is flagged as trending right now — try asking about a specific category instead.";
    return `Trending right now: ${trending.map((a) => `"${a.title}"`).join(", ")}.`;
  }

  const category = findCategoryMatch(question);
  if (category) {
    const matches = sorted.filter((a) => a.category === category.id).slice(0, 3);
    if (matches.length === 0) return `I don't have any ${category.label} stories in the feed right now.`;
    return `In ${category.label}: ${matches.map((a) => `"${a.title}"`).join("; ")}.`;
  }

  const country = findCountryMatch(question);
  if (country) {
    const matches = sorted.filter((a) => a.country === country.code).slice(0, 3);
    if (matches.length === 0) return `I don't have any stories from ${country.label} in the feed right now.`;
    return `From ${country.label}: ${matches.map((a) => `"${a.title}"`).join("; ")}.`;
  }

  if (q.includes("summar") || q.includes("today") || q.includes("recap") || q.includes("brief")) {
    const top = sorted.slice(0, 3);
    return `Here's a quick recap: ${top
      .map((a) => `${NewsData.categoryLabel(a.category)} — ${a.aiSummary}`)
      .join(" ")}`;
  }

  // Fallback: try a loose title-word match, then give up gracefully
  const words = q.split(/\W+/).filter((w) => w.length > 3);
  const loose = sorted.find((a) => words.some((w) => a.title.toLowerCase().includes(w)));
  if (loose) return `Closest match I found: "${loose.title}" — ${loose.aiSummary}`;

  return "I couldn't find a story matching that. Try asking about a category (like Sports or Business), a country, or say \"what's trending\".";
}
