/**
 * API-level deduplication of articles before returning them.
 * Reuses the same dedup logic as ingestion, applied to the
 * result set so any duplicates that slipped through ingestion
 * are caught before the frontend sees them.
 *
 * Exact ID and normalized URL first; conservative normalized-title
 * similarity only as a fallback within the same source.
 * Keeps the most recent article when duplicates are found.
 *
 * Correctness guarantee: if an older article appears first and a newer
 * duplicate is encountered later, the newer always wins — the maps are
 * built in chronological order so newer entries overwrite older ones,
 * and the output is extracted from maps, not from an intermediate array.
 */
const { titleSimilarity } = require("../db/articleRepository");

// Threshold for API-level title-similarity dedup (conservative).
const API_DUP_TITLE_SIMILARITY_THRESHOLD = 0.95;

function deduplicateArticles(articles) {
  // Sort by publishedAt ascending so newer articles overwrite older ones
  // when building the maps. This guarantees the newest article always
  // wins for both ID and URL keys, regardless of input order.
  const sorted = [...articles].sort(
    (a, b) => new Date(a.publishedAt) - new Date(b.publishedAt)
  );

  const byId = new Map();
  const byUrl = new Map();

  // Process oldest first; later (newer) entries overwrite
  for (const article of sorted) {
    byId.set(article.id, article);
    const normUrl = article.normalizedUrl || article.url || null;
    if (normUrl) byUrl.set(normUrl, article);
  }

  // Collect candidates from byId values. byId already contains the
  // newest article for each ID because newer entries overwrote older ones.
  const candidates = Array.from(byId.values());

  // URL-based dedup: for articles sharing a normalized URL but having
  // different IDs, keep only the newest one.
  // Build URL → newest article mapping from candidates.
  const urlToNewest = new Map();
  for (const article of candidates) {
    const normUrl = article.normalizedUrl || article.url || null;
    if (normUrl) {
      const existing = urlToNewest.get(normUrl);
      if (!existing || new Date(article.publishedAt) > new Date(existing.publishedAt)) {
        urlToNewest.set(normUrl, article);
      }
    }
  }

  // Filter candidates: keep only the URL-winner for each normalized URL.
  // For articles with no URL, keep them all.
  const unique = [];
  const added = new Set();

  for (const article of candidates) {
    const normUrl = article.normalizedUrl || article.url || null;
    if (normUrl && urlToNewest.has(normUrl)) {
      const winner = urlToNewest.get(normUrl);
      // If this article IS the winner (or already added), add it.
      // If it's NOT the winner (older duplicate), skip it.
      if (winner === article && !added.has(article)) {
        unique.push(article);
        added.add(article);
      }
      // If winner !== article, it's an older duplicate — skip
      continue;
    }
    // No normalized URL or no URL conflict — keep this article
    if (!added.has(article)) {
      unique.push(article);
      added.add(article);
    }
  }

  // Title-similarity fallback: catch same-story-different-id/url cases.
  // Scan candidates with the same source name and high title overlap.
  const result = [];
  const usedIds = new Set();

  for (let i = 0; i < unique.length; i++) {
    if (usedIds.has(unique[i].id)) continue;

    for (let j = i + 1; j < unique.length; j++) {
      if (usedIds.has(unique[j].id)) continue;

      const a = unique[i];
      const b = unique[j];
      const srcA = a.source?.name || null;
      const srcB = b.source?.name || null;
      if (!srcA || !srcB || srcA !== srcB) continue;

      const sim = titleSimilarity(a.title, b.title);
      if (sim >= API_DUP_TITLE_SIMILARITY_THRESHOLD) {
        // Keep the most recent of the two
        const winner = new Date(a.publishedAt) >= new Date(b.publishedAt) ? a : b;
        const loser = winner === a ? b : a;
        usedIds.add(loser.id);
      }
    }
    if (!usedIds.has(unique[i].id)) {
      result.push(unique[i]);
    }
  }

  // Final sort: return newest-first so /api/news consumers see latest articles first
  result.sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt));

  return result;
}

module.exports = { deduplicateArticles, API_DUP_TITLE_SIMILARITY_THRESHOLD };
