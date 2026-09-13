/**
 * NewsMind AI — Enrichment Cache
 * In-memory only (resets on server restart) — fine for a demo/coursework
 * deployment. Keyed by the normalized article's `id` (see
 * providers/newsData.js) so the same story fetched on a later poll
 * doesn't re-spend Gemini/Google Fact Check quota, regardless of which
 * news provider produced it.
 * FIFO-evicts once it gets too large so long-running servers don't leak
 * memory.
 */

const MAX_ENTRIES = 500;
const store = new Map();

function get(id) {
  return store.get(id) || null;
}

function set(id, value) {
  if (store.size >= MAX_ENTRIES) {
    const oldestKey = store.keys().next().value;
    store.delete(oldestKey);
  }
  store.set(id, value);
}

module.exports = { get, set };
