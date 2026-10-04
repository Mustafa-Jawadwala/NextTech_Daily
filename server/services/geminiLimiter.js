/**
 * GLOBAL, in-process limiter for the Gemini SECONDARY provider.
 *
 * Why this exists: the ingestion scheduler runs multiple feeds whose ticks
 * can overlap (server/services/ingestion.js), so without coordination two
 * feeds could fire Gemini requests at the same instant and trip the
 * free-tier 429 RESOURCE_EXHAUSTED limit. This limiter is deliberately
 * small and reliable — it does NOT add retries (that would hammer Gemini
 * after a 429); it only:
 *
 *   1. Serializes Gemini calls process-wide (concurrency = 1) so concurrent
 *      feeds can never burst Gemini.
 *   2. Optionally paces calls with a minimum spacing (GEMINI_MIN_INTERVAL_MS,
 *      default 4000ms ≈ under 15 RPM) so a backlog of fallbacks stays within
 *      quota. Set GEMINI_MIN_INTERVAL_MS=0 to disable spacing (e.g. in tests).
 *
 * It is intentionally stateless beyond the serialization chain: there is no
 * cross-call "cooldown" flag, so a single transient 429 can never silently
 * disable Gemini for later articles. A failed task rejects to the caller,
 * which decides whether to fall through to NVIDIA.
 */

let chain = Promise.resolve();
let lastRunAt = 0;

function minIntervalMs() {
  const raw = process.env.GEMINI_MIN_INTERVAL_MS;
  if (raw === undefined || raw === "") return 4000;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

const sleep = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

/**
 * Runs `task` (a function returning a promise) under the global limiter.
 * Resolves/rejects with whatever `task` resolves/rejects to; the internal
 * chain is kept alive regardless of outcome so one failure never stalls the
 * queue.
 */
function schedule(task) {
  const result = chain.then(async () => {
    const gap = minIntervalMs();
    if (gap > 0) {
      const wait = gap - (Date.now() - lastRunAt);
      if (wait > 0) await sleep(wait);
    }
    lastRunAt = Date.now();
    return task();
  });
  // Swallow result/error on the chain itself so it never rejects for the next task.
  chain = result.then(() => undefined, () => undefined);
  return result;
}

module.exports = { schedule };
