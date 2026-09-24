/**
 * NextTechDaily — Shared utilities
 */

/** Format a Date (or ISO string) as a relative "time ago" string. */
export function timeAgo(input) {
  const date = input instanceof Date ? input : new Date(input);
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000);

  const ranges = [
    ["y", 31536000],
    ["mo", 2592000],
    ["d", 86400],
    ["h", 3600],
    ["m", 60],
  ];

  for (const [label, secondsInUnit] of ranges) {
    const value = Math.floor(seconds / secondsInUnit);
    if (value >= 1) return `${value}${label} ago`;
  }
  return "just now";
}

/** Clamp a number between min/max. */
export function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

/**
 * Builds the real, shareable article URL from the browser's CURRENT origin
 * and the app's actual /news/:id route — never the API URL, the homepage, or
 * a hardcoded host. The id is encoded because the backend can fall back to a
 * raw article URL as the id (contains "/" "?" "&"), matching the same rule
 * NewsCard / StoryCard / NewsDetails use for their <Link> targets.
 * Returns null when there is no usable id, so callers never share a URL
 * containing "undefined".
 */
export function articleShareUrl(article) {
  if (!article || article.id === undefined || article.id === null || article.id === "") {
    return null;
  }
  return `${window.location.origin}/news/${encodeURIComponent(article.id)}`;
}

/**
 * Legacy clipboard write for browsers/contexts where the async Clipboard API
 * is unavailable (older browsers, non-secure origins). Returns true only when
 * the copy actually succeeds, so callers never falsely claim success.
 */
function legacyCopy(text) {
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/**
 * Shares an article everywhere the Share action appears (NewsCard, StoryCard,
 * Article Details). Single source of truth so every Share button behaves
 * identically.
 *
 * Flow:
 *   1. Build the real article URL (articleShareUrl). Abort honestly if none.
 *   2. Prefer the native Web Share API when available — the OS share sheet.
 *      A user-cancelled share (AbortError) is a no-op: no toast, no clipboard
 *      fallback (the user deliberately dismissed it).
 *   3. Otherwise (or if native share errors for a non-cancel reason) copy the
 *      URL to the clipboard — async Clipboard API first, legacy execCommand
 *      as a fallback.
 *   4. Only surface "Link copied to clipboard" when the copy REALLY succeeded;
 *      on any real failure surface an honest error instead.
 *
 * `showToast(message, variant)` is the app's toast fn (from ToastContext).
 */
export async function shareArticle(article, showToast) {
  const url = articleShareUrl(article);
  if (!url) {
    showToast?.("Unable to share this article — no valid link.", "error");
    return { ok: false, reason: "no-url" };
  }

  // 1) Native share sheet where supported.
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share({ title: article.title || "NextTech Daily", url });
      return { ok: true, method: "share" };
    } catch (err) {
      // User dismissed the native sheet — respect that, do nothing further.
      if (err && err.name === "AbortError") {
        return { ok: false, method: "share", cancelled: true };
      }
      // Any other native-share failure falls through to clipboard copy.
    }
  }

  // 2) Clipboard copy fallback — async API, then legacy.
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(url);
      showToast?.("Link copied to clipboard", "success");
      return { ok: true, method: "clipboard" };
    }
  } catch {
    // Permission denied / not allowed — try the legacy path before giving up.
  }

  if (legacyCopy(url)) {
    showToast?.("Link copied to clipboard", "success");
    return { ok: true, method: "clipboard-legacy" };
  }

  showToast?.("Unable to copy link. Please try again.", "error");
  return { ok: false, reason: "copy-failed" };
}

/** Debounce a function call. */
export function debounce(fn, delay = 300) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

/** Converts a 2-letter ISO country code (e.g. "US") into its flag emoji. */
export function countryFlag(code) {
  if (!code || code.length !== 2) return "🏳️";
  return code
    .toUpperCase()
    .replace(/./g, (char) => String.fromCodePoint(127397 + char.charCodeAt(0)));
}

/** The top N trending articles from a live feed — shared by Dashboard's
 * rail and the Sidebar's mobile/tablet "Trending Topics" section, so
 * both read the same definition of "trending" instead of two copies. */
export function getTrendingArticles(articles, limit = 5) {
  return articles.filter((a) => a.trending).slice(0, limit);
}

/* --------------------------------------------------------------------------
   Deterministic editorial selection (Dashboard / Home hierarchy)
   --------------------------------------------------------------------------
   These pick the Lead Story and Important Stories from REAL article fields
   only — recency, then trust as a tie-break. There is no invented
   "importance"/"popularity" score anywhere: two stories published at the
   same instant are ordered by trust tier (Verified / Likely Accurate rank
   above the rest) and then by the real numeric trust score. Same input feed
   always yields the same picks (pure, stable across renders).
   -------------------------------------------------------------------------- */

const TRUST_TIER_RANK = { Verified: 2, "Likely Accurate": 1 };

function trustRank(article) {
  return TRUST_TIER_RANK[article?.trust?.label] ?? 0;
}

/** Newest first; ties broken by trust tier, then real trust score. */
function byRecencyThenTrust(a, b) {
  const byTime = new Date(b.publishedAt) - new Date(a.publishedAt);
  if (byTime !== 0) return byTime;
  const byTier = trustRank(b) - trustRank(a);
  if (byTier !== 0) return byTier;
  return (b.trust?.score ?? 0) - (a.trust?.score ?? 0);
}

/* NextTechDaily is a technology/AI publication, so the single dominant Lead
   Story must be a technology-relevant story — not whatever unrelated article
   (a medical study, a sports result) happens to be the newest thing in the
   feed. This ranks a real article's topical fit for the homepage lead using
   the category the backend already assigns; it is used ONLY to pick the Lead.
   The "What's happening now" wire stays purely chronological (recency), so
   this never hides fresh non-tech stories from the feed — it only decides
   which story earns the hero slot. Categories not listed fall to 0, so health
   / sports / politics can still lead only when nothing more relevant exists. */
const LEAD_RELEVANCE_RANK = {
  tech: 4,
  ai: 4,
  business: 3,
  science: 3,
  world: 2,
  climate: 2,
};

function leadRelevance(article) {
  return LEAD_RELEVANCE_RANK[article?.category] ?? 0;
}

/**
 * Picks the single Lead Story. Candidates need a usable cover image, a
 * title, and a summary; among those the most topically relevant to a tech
 * homepage wins, with recency (then trust) as the tie-break — so the newest
 * technology/AI story leads rather than an unrelated article that merely
 * happens to be newest. Falls back to the newest complete article, then the
 * newest article overall, and to null on an empty feed.
 */
export function selectLeadStory(articles) {
  if (!Array.isArray(articles) || articles.length === 0) return null;
  const sorted = [...articles].sort(byRecencyThenTrust);
  const complete = sorted.filter((a) => a.title && a.cover && a.aiSummary);
  const pool = complete.length ? complete : sorted;
  return [...pool].sort((a, b) => {
    const byRelevance = leadRelevance(b) - leadRelevance(a);
    if (byRelevance !== 0) return byRelevance;
    return byRecencyThenTrust(a, b);
  })[0] || null;
}

/**
 * Picks the next N Important Stories after the Lead. `excludeIds` (the Lead
 * id, and anything else already placed) are removed first so no article can
 * appear in more than one slot. Same recency-then-trust ordering as the Lead.
 */
export function selectImportantStories(articles, excludeIds = [], count = 3) {
  if (!Array.isArray(articles)) return [];
  const exclude = new Set(excludeIds);
  return articles
    .filter((a) => !exclude.has(a.id))
    .sort(byRecencyThenTrust)
    .slice(0, count);
}

/**
 * Builds the whole front-page hierarchy in one deterministic pass so the
 * Dashboard's sections never overlap and never invent ordering:
 *
 *   lead      — the single dominant story (selectLeadStory).
 *   wire      — "What's Happening Now": the freshest stream after the lead,
 *               newest first, bounded to `wireCount`.
 *   discovery — "What Else Is Worth Reading": the next slice after the wire,
 *               a curated handful for the discovery grid (never the same
 *               stories as the lead or the wire in the default/all view).
 *   rest      — everything after that, still recency-ordered, so a category
 *               filter can widen the wire from the full remainder if needed.
 *
 * All slices are cut from one recency-then-trust ordering (byRecencyThenTrust)
 * with the lead removed first, so the three sections are disjoint in the
 * default view and the whole thing is pure/stable for a given feed.
 */
export function selectFrontPage(articles, { wireCount = 14, discoveryCount = 6 } = {}) {
  const lead = selectLeadStory(articles);
  const ordered = (Array.isArray(articles) ? [...articles] : [])
    .filter((a) => !lead || a.id !== lead.id)
    .sort(byRecencyThenTrust);

  const wire = ordered.slice(0, wireCount);
  const discovery = ordered.slice(wireCount, wireCount + discoveryCount);
  const rest = ordered.slice(wireCount + discoveryCount);

  return { lead, wire, discovery, rest, ordered };
}

/**
 * "Topics in Focus": a deterministic tally of how many stories each category
 * has in the current feed. Real counts only — this is category frequency, NOT
 * popularity/velocity/engagement (no such signal exists in the data). Sorted
 * by count desc, then category name for a stable order on ties.
 */
export function getTopicsInFocus(articles, limit = 5) {
  if (!Array.isArray(articles)) return [];
  const counts = new Map();
  for (const a of articles) {
    if (!a.category) continue;
    counts.set(a.category, (counts.get(a.category) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category))
    .slice(0, limit);
}

/**
 * "Top Sources": a deterministic tally of how many stories each source (by
 * name) contributes to the current feed. Real counts only — this is source
 * frequency in the loaded feed, NOT reach, authority, or popularity. Sorted by
 * count desc, then source name for a stable order on ties.
 */
export function getTopSources(articles, limit = 6) {
  if (!Array.isArray(articles)) return [];
  const counts = new Map();
  for (const a of articles) {
    const name = a.source;
    if (!name) continue;
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([source, count]) => ({ source, count }))
    .sort((a, b) => b.count - a.count || a.source.localeCompare(b.source))
    .slice(0, limit);
}
