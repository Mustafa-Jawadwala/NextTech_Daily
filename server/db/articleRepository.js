const { getDb } = require("./mongodb");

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
 * this `url` is already stored. `url` is optional (some articles have
 * none); when absent, only `id` is checked. Used before persisting/
 * enriching an incoming article so genuinely-existing stories are
 * skipped rather than re-processed.
 */
async function articleExists({ id, url }) {
  const db = await getDb();
  const query = url ? { $or: [{ id }, { url }] } : { id };
  const existing = await db.collection(COLLECTION).findOne(query, { projection: { _id: 1 } });
  return !!existing;
}

/**
 * Plain insert. Duplicate-safe: if an article with this `id` already
 * exists (unique index in mongodb.js), this resolves normally instead
 * of throwing — the caller doesn't need its own duplicate-catching
 * logic. Prefer `upsertArticle` for the live news flow, where you also
 * want to refresh an existing document (e.g. with new enrichment)
 * rather than just skip it.
 */
async function insertArticle(article) {
  const db = await getDb();
  try {
    await db.collection(COLLECTION).insertOne(article);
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
 */
async function upsertArticle(article) {
  const db = await getDb();
  await db.collection(COLLECTION).updateOne(
    { id: article.id },
    { $set: article },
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

module.exports = { findArticleById, articleExists, insertArticle, upsertArticle, getRecentArticles };
