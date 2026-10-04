// A small pool of generic news-themed cover photos, used only when a
// provider gives no image for an article. Picking one deterministically
// per article (see fallbackImageFor) instead of a single hardcoded URL
// means missing-image articles don't all render as the exact same
// photo — while still being stable across re-renders for the same
// article (not re-randomized every fetch).
const FALLBACK_IMAGES = [
  "https://images.unsplash.com/photo-1504711434969-e33886168f5c",
  "https://images.unsplash.com/photo-1495020689067-958852a7765e",
  "https://images.unsplash.com/photo-1585829365295-ab7cd400c167",
  "https://images.unsplash.com/photo-1495474472287-4d71bcdd2085",
  "https://images.unsplash.com/photo-1516321318423-f06f85e504b3",
  "https://images.unsplash.com/photo-1526374965328-7f61d4dc18c5",
];

/**
 * Deterministically picks a fallback image for an article with no
 * provider image, based on a simple hash of its id. Same article
 * always gets the same fallback (no flicker between renders); different
 * articles spread across the pool instead of all matching one photo.
 * This is purely a display fallback — it is never used to compare or
 * deduplicate articles.
 */
function fallbackImageFor(id) {
  const key = String(id || "");
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_IMAGES[hash % FALLBACK_IMAGES.length];
}

/**
 * Maps one enriched article from the backend (either /api/news's
 * `results[]` or /api/news/:id's `result`) into the shape NextTech
 * Daily's components expect. The backend guarantees the normalized
 * Article Schema (id, title, description, url, image, publishedAt,
 * source: { name, country, ... }) plus AI enrichment (category,
 * summary, simpleExplanation, sentiment, trust) — see
 * server/providers/newsData.js and server/services/enrichArticle.js —
 * so this is a light shape adapter, not field-guessing across multiple
 * possible provider field names.
 *
 * Shared by useNewsFeed (the list) and useArticle (a single lookup) so
 * both endpoints produce identical article shapes — no drift between
 * how a story looks in the feed vs. on its own detail page.
 */
export function mapApiArticle(item) {
  return {
    id: item.id,
    title: item.title,
    // The stored category is authoritative. A story whose AI enrichment failed
    // is stored with category null and stays "uncategorized" — it must NOT be
    // relabelled "world" (that put unclassified/Indian general news in World).
    category: item.category || "uncategorized",
    country: item.source?.country || "US",
    source: item.source?.name || "Unknown Source",
    publishedAt: item.publishedAt || new Date().toISOString(),
    cover: item.image || fallbackImageFor(item.id),
    url: item.url || null,
    // Real publisher text (provider description + content). Used only by the
    // detail page's "Original article" section; never AI-generated.
    description: item.description || "",
    content: item.content || "",
    sentiment: item.sentiment || "neutral",
    aiSummary: item.summary || item.description || "AI summary is not available.",
    aiSimple: item.simpleExplanation || item.description || "Simple explanation is not available.",
    // Optional structured-briefing fields. Kept null (not defaulted to filler)
    // so NewsDetails can show an honest "unavailable" state — older articles
    // enriched before these fields existed simply carry null.
    whyItMatters: item.whyItMatters || null,
    whatsConnected: item.whatsConnected || null,
    marketImpact: item.marketImpact || null,
    trust: item.trust || null,
    trending: false,
    isLive: true,
  };
}
