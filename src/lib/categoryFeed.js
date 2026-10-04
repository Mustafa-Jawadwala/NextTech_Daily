// Pure helpers for category feeds / counts / the Tech & AI feed. No React, no
// I/O. The stored article `category` (assigned once by the AI enrichment
// pipeline) is the ONLY source of truth: nothing here re-classifies an article
// from its title, source or country.
import { CATEGORIES } from "../data/mockData.js";

/** The Tech & AI feed is exactly these two EXISTING categories — nothing else. */
export const TECH_AI_CATEGORIES = ["ai", "tech"];

export const categoryById = (id) => CATEGORIES.find((c) => c.id === id) || null;
export const isKnownCategory = (id) => categoryById(id) !== null;

/** "AI News" / "Technology News" / "Sports News"… */
export function categoryTitle(id) {
  if (id === "ai") return "AI News";
  const cat = categoryById(id);
  return cat ? `${cat.label} News` : "News";
}

/** "Latest AI stories" / "Latest technology stories" / "Latest sports stories"… */
export function categorySubtitle(id) {
  if (id === "ai") return "Latest AI stories";
  const cat = categoryById(id);
  return cat ? `Latest ${cat.label.toLowerCase()} stories` : "Latest stories";
}

/**
 * Defensive guard on top of the server's exact-category filter: keep only
 * articles whose stored category is one of `ids`, de-duplicated by id. A
 * mixed/stale response can therefore never leak another category (or an
 * uncategorized story) into a category feed.
 */
export function onlyCategories(articles, ids) {
  const allowed = new Set(ids);
  const seen = new Set();
  const out = [];
  for (const a of articles || []) {
    if (!a || !allowed.has(a.category) || seen.has(a.id)) continue;
    seen.add(a.id);
    out.push(a);
  }
  return out;
}

/** Total stored articles for one or more category ids, from /api/categories.
 * Returns null while counts are unavailable (never a guessed 0). */
export function totalFor(counts, ids, ready = true) {
  if (!ready) return null;
  return ids.reduce((sum, id) => sum + (Number.isFinite(counts?.[id]) ? counts[id] : 0), 0);
}
