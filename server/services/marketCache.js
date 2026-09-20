/**
 * NextTechDaily — Market Section Cache
 *
 * Three responsibilities, all needed for /api/market's section-level
 * failure model (see services/market.js):
 *
 * 1. TTL freshness — a fresh cache hit skips the upstream call entirely.
 * 2. Single-flight — if N callers ask for the same not-yet-cached key at
 *    once (e.g. several concurrent /api/market requests arriving before
 *    the first one finishes), only ONE upstream fetch happens; the rest
 *    await that same in-flight promise. Without this, a burst of
 *    concurrent requests during a cold cache multiplies provider calls.
 * 3. Stale-on-failure — if the upstream fetch fails and a previous
 *    successful value is still within STALE_MAX_AGE_MS, that value is
 *    returned with `fresh: false` so the caller can mark it "showing
 *    previous data" rather than either crashing or silently presenting
 *    stale data as current (see services/market.js's envelope builder).
 *    Past STALE_MAX_AGE_MS, a value is treated as gone — never served,
 *    however old, pretending to be usable.
 *
 * In-memory, resets on restart — same "fine for a demo/coursework
 * deployment" trade-off as the rest of this backend's caching.
 */

const STALE_MAX_AGE_MS = 24 * 60 * 60 * 1000; // never serve data older than this, even as "stale"

const store = new Map(); // key -> { value, computedAt, expiresAt }
const inFlight = new Map(); // key -> Promise

/**
 * Returns { value, fresh, computedAt } on success (fresh from cache or
 * freshly computed), or { value, fresh: false, computedAt, error } if
 * computeFn failed but a usable stale value exists. Throws only if
 * computeFn failed AND there is no usable (non-expired-past-staleness)
 * previous value — callers decide what an empty/failed section looks
 * like from there (see services/market.js).
 */
async function getOrCompute(key, ttlSeconds, computeFn) {
  const entry = store.get(key);
  const now = Date.now();

  if (entry && now < entry.expiresAt) {
    return { value: entry.value, fresh: true, computedAt: entry.computedAt };
  }

  if (inFlight.has(key)) {
    return inFlight.get(key);
  }

  const promise = (async () => {
    try {
      const value = await computeFn();
      const computedAt = Date.now();
      store.set(key, { value, computedAt, expiresAt: computedAt + ttlSeconds * 1000 });
      return { value, fresh: true, computedAt };
    } catch (err) {
      if (entry && now - entry.computedAt <= STALE_MAX_AGE_MS) {
        return { value: entry.value, fresh: false, computedAt: entry.computedAt, error: err.message };
      }
      throw err;
    } finally {
      inFlight.delete(key);
    }
  })();

  inFlight.set(key, promise);
  return promise;
}

/** Test/diagnostic use only — not called by normal request handling. */
function _reset() {
  store.clear();
  inFlight.clear();
}

module.exports = { getOrCompute, _reset };
