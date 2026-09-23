const { getDb } = require("./mongodb");
const { normalizeUrl } = require("./urlNormalizer");

const COLLECTION = "articles";

/**
 * Persistence layer for normalized articles (see providers/newsData.js
 * for the schema — { id, title, description, content, url, image,
 * publishedAt, source }, plus whatever the enrichment pipeline in
 * services/enrichArticle.js adds on top: category, summary,
 * simpleExplanation, sentiment, trust).
 *
 * Every function here throws on failure rather than swallowing it —
 * MongoDB being temporarily unavailable should degrade persistence,
 * not silently hide it. The call site (server.js) decides how to
 * degrade: it wraps these calls in try/catch so a MongoDB outage never
 * blocks the /api/news response, it just means that request's articles
 * won't be persisted.
 */

async function findArticleById(id) {
  const db = await getDb();
  return db.collection(COLLECTION).findOne({ id }, { projection: { _id: 0 } });
}

/**
 * Duplicate check for ingestion — true if an article with this `id` OR
 * this normalized `url` is already stored. `url` is optional (some
 * articles have none); when absent, only `id` is checked.
 *
 * URL comparison uses the normalized form (tracking params, www, trailing
 * slash, fragments stripped) so the same story arriving with slightly
 * different URL decorations on subsequent polls is still caught — e.g.
 *
 *   https://example.com/article?utm_source=rss
 *   https://www.example.com/article?utm_source=twitter&utm_medium=social
 *
 * …are treated as the same URL. The normalized value is also stored on
 * the document (as `normalizedUrl`) at write time, so this lookup uses an
 * indexed field rather than re-normalizing at read time.
 *
 * Used before persisting/enriching an incoming article so genuinely-
 * existing stories are skipped rather than re-processed.
 */
async function articleExists({ id, url }) {
  const db = await getDb();
  const normalized = normalizeUrl(url);
  const query = normalized ? { $or: [{ id }, { normalizedUrl: normalized }] } : { id };
  const existing = await db.collection(COLLECTION).findOne(query, { projection: { _id: 1 } });
  return !!existing;
}

/**
 * Looks up an existing article by normalized URL (when the incoming `id`
 * differs but the story is the same). Used during ingestion to reconcile
 * an incoming article onto the correct existing document, even when the
 * provider assigned it a fresh `id` this poll but the same `url`.
 *
 * Returns the existing document's `id` (for upsert) or `null` if none
 * found by URL.
 */
async function findExistingByNormalizedUrl(url) {
  const db = await getDb();
  const normalized = normalizeUrl(url);
  if (!normalized) return null;
  const existing = await db.collection(COLLECTION).findOne(
    { normalizedUrl: normalized },
    { projection: { _id: 0, id: 1, url: 1, title: 1, publishedAt: 1 } }
  );
  return existing;
}

/**
 * Finds the best candidate for a near-duplicate of the given article by
 * title similarity within the same source, excluding the article's own id.
 * Uses a simple normalized-title prefix + word-overlap check: conservative
 * by design to avoid false-positive deduplication of unrelated stories
 * that happen to share a few words.
 *
 * Returns the existing document or null.
 */
function normalizeTitleForCompare(title) {
  if (!title) return "";
  return title
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Simple word-set Jaccard similarity on two normalized title strings. */
function titleSimilarity(a, b) {
  const na = normalizeTitleForCompare(a).split(" ").filter(Boolean);
  const nb = normalizeTitleForCompare(b).split(" ").filter(Boolean);
  if (na.length === 0 || nb.length === 0) return 0;

  const setA = new Set(na);
  const setB = new Set(nb);
  const intersect = [...setA].filter((w) => setB.has(w)).length;
  const union = new Set([...setA, ...setB]).size;
  return union === 0 ? 0 : intersect / union;
}

/**
 * Finds the most similar existing article by title within the same
 * source name, excluding a given article id. Used as a fallback
 * dedup path when neither `id` nor `normalizedUrl` matches.
 *
 * Returns the best candidate document or null if no sufficiently
 * similar article exists.
 */
async function findArticleByTitleSimilarity(article) {
  const db = await getDb();
  const sourceName = article.source?.name || null;
  if (!sourceName) return null;

  // Only look at recent articles to bound the query cost.
  const recent = await db
    .collection(COLLECTION)
    .find({ source: { name: sourceName }, id: { $ne: article.id } })
    .sort({ publishedAt: -1 })
    .limit(20)
    .toArray();

  let best = null;
  let bestScore = 0;

  for (const candidate of recent) {
    const score = titleSimilarity(article.title, candidate.title || "");
    if (score > bestScore && score >= TITLE_SIMILARITY_THRESHOLD) {
      bestScore = score;
      best = candidate;
    }
  }

  return best;
}

const TITLE_SIMILARITY_THRESHOLD = 0.9;

/**
 * Plain insert. Duplicate-safe: if an article with this `id` already
 * exists (unique index in mongodb.js), this resolves normally instead
 * of throwing — the caller doesn't need its own duplicate-catching
 * logic. Prefer `upsertArticle` for the live news flow, where you also
 * want to refresh an existing document (e.g. with new enrichment)
 * rather than just skip it.
 *
 * At insert time we also compute and store `normalizedUrl` for fast
 * URL-based duplicate checks on subsequent polls.
 */
async function insertArticle(article) {
  const db = await getDb();
  const toInsert = {
    ...article,
    ...(article.url && { normalizedUrl: normalizeUrl(article.url) }),
  };
  try {
    await db.collection(COLLECTION).insertOne(toInsert);
    return { inserted: true, duplicate: false };
  } catch (err) {
    if (err.code === 11000) {
      return { inserted: false, duplicate: true };
    }
    throw err;
  }
}

/**
 * Insert-or-update by normalized `id`. This is the duplicate-safe write
 * used by the live news flow: the same story fetched again on a later
 * poll just updates its existing document (e.g. with fresh enrichment)
 * instead of erroring or creating a second copy.
 *
 * At upsert time we also refresh the stored `normalizedUrl` field so
 * URL-based lookups stay current if the provider ever changes how it
 * constructs links for the same story.
 */
async function upsertArticle(article) {
  const db = await getDb();
  const toUpsert = {
    ...article,
    ...(article.url && { normalizedUrl: normalizeUrl(article.url) }),
  };
  await db.collection(COLLECTION).updateOne(
    { id: article.id },
    { $set: toUpsert },
    { upsert: true }
  );
}

/**
 * The MongoDB-first read path for /api/news: recent processed articles,
 * newest first, `_id` excluded so nothing MongoDB-internal reaches the
 * frontend. A plain find + sort + limit against the `{ publishedAt: -1 }`
 * index in mongodb.js — no aggregation, no joins.
 *
 * Returns exactly the normalized + enriched article shape already used
 * elsewhere (see providers/newsData.js and services/enrichArticle.js) —
 * callers don't need to reshape anything.
 */
async function getRecentArticles({ limit = 50 } = {}) {
  const db = await getDb();
  return db
    .collection(COLLECTION)
    .find({}, { projection: { _id: 0 } })
    .sort({ publishedAt: -1 })
    .limit(limit)
    .toArray();
}

/** Escapes a user-supplied string so it can be used as a literal inside a
 * RegExp — a search term like "C++" or "$100" must match verbatim, never be
 * interpreted as regex metacharacters (also prevents ReDoS-style abuse). */
function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Filtered read for the search / Explore path. Same collection, same sort,
 * same projection and shape as getRecentArticles — the ONLY difference is a
 * Mongo filter built from optional query params, so search reaches the whole
 * stored dataset instead of just the newest 50 the default feed returns:
 *
 *   q        — case-insensitive substring across title / description / summary
 *   category — exact category match (ignored for "all")
 *   source   — case-insensitive substring on source.name
 *
 * All inputs are regex-escaped (treated as literal text, never as patterns).
 * With no params this would return the same newest-N as getRecentArticles, but
 * server.js only routes here when at least one filter is present, so the
 * default feed behavior is left completely untouched.
 */
async function searchArticles({ q = "", category = "", source = "", limit = 60 } = {}) {
  const db = await getDb();
  const filter = {};

  const term = String(q || "").trim();
  if (term) {
    const rx = new RegExp(escapeRegex(term), "i");
    filter.$or = [{ title: rx }, { description: rx }, { summary: rx }];
  }

  const cat = String(category || "").trim();
  if (cat && cat !== "all") filter.category = cat;

  const src = String(source || "").trim();
  if (src) filter["source.name"] = new RegExp(escapeRegex(src), "i");

  const safeLimit = Math.min(Math.max(Number(limit) || 60, 1), 100);

  return db
    .collection(COLLECTION)
    .find(filter, { projection: { _id: 0 } })
    .sort({ publishedAt: -1 })
    .limit(safeLimit)
    .toArray();
}

module.exports = { findArticleById, articleExists, findExistingByNormalizedUrl, insertArticle, upsertArticle, getRecentArticles, searchArticles, findArticleByTitleSimilarity, normalizeTitleForCompare, titleSimilarity };

