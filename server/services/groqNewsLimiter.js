/**
 * GLOBAL, in-process rate limiter for the Groq NEWS ENRICHMENT provider.
 *
 * Why this exists: the ingestion scheduler runs 7+ feeds whose ticks can
 * overlap (server/services/ingestion.js). Without coordination, concurrent
 * feeds can fire Groq requests simultaneously and exceed the organization's
 * 8,000 TPM (tokens-per-minute) limit, causing cascading HTTP 429 errors.
 *
 * This limiter is DELIBERATELY SEPARATE from both:
 *   - The Gemini limiter (server/services/geminiLimiter.js)
 *   - The AI Assistant's Groq client (server/services/assistant.js)
 * It applies ONLY to calls routed through groqNewsEnrichment.js.
 *
 * Strategy:
 *   1. Serializes Groq news calls process-wide (concurrency = 1) so
 *      overlapping feeds can never burst the API simultaneously.
 *   2. Enforces minimum spacing between requests (GROQ_NEWS_MIN_INTERVAL_MS,
 *      default 4000ms) to spread token usage across the minute window.
 *   3. Tracks approximate TPM usage with a rolling 60-second window and
 *      pauses if the estimated usage would exceed the configured limit.
 *   4. On a 429 response, applies a cooldown (from retry-after header or
 *      a bounded exponential backoff) BEFORE releasing the next queued call.
 *
 * It is intentionally stateless beyond the serialization chain and the
 * rolling-window token tracker: there is no persistent "disabled" flag,
 * so a single transient 429 can never silently disable Groq for all
 * future articles. A failed task rejects to the caller, which decides
 * whether to fall through to Gemini → NVIDIA.
 *
 * Configurable via environment variables:
 *   GROQ_NEWS_MIN_INTERVAL_MS   — minimum ms between calls (default 4000)
 *   GROQ_NEWS_TPM_LIMIT         — soft TPM cap (default 7000, below the 8K org limit)
 *   GROQ_NEWS_EST_TOKENS_PER_CALL — estimated tokens per enrichment call (default 1600)
 */

let chain = Promise.resolve();
let lastRunAt = 0;

// Rolling-window token tracker: array of { timestamp, tokens } entries
const tokenLog = [];

// Cooldown state: when a 429 is received, this is set to the time at which
// the next request should be allowed. The serializer checks this before
// dispatching.
let cooldownUntil = 0;

// ── Configuration ────────────────────────────────────────────────────

function minIntervalMs() {
  const raw = process.env.GROQ_NEWS_MIN_INTERVAL_MS;
  if (raw === undefined || raw === "") return 4000;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : 4000;
}

function tpmLimit() {
  const raw = process.env.GROQ_NEWS_TPM_LIMIT;
  if (raw === undefined || raw === "") return 7000;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 7000;
}

function estTokensPerCall() {
  const raw = process.env.GROQ_NEWS_EST_TOKENS_PER_CALL;
  if (raw === undefined || raw === "") return 1600;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 1600;
}

const sleep = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

// ── Token tracking ───────────────────────────────────────────────────

/** Prune entries older than 60 seconds. */
function pruneTokenLog(now) {
  const cutoff = now - 60000;
  while (tokenLog.length > 0 && tokenLog[0].timestamp < cutoff) {
    tokenLog.shift();
  }
}

/** Return the total tokens used in the last 60 seconds. */
function recentTokenUsage(now) {
  pruneTokenLog(now);
  let total = 0;
  for (const entry of tokenLog) {
    total += entry.tokens;
  }
  return total;
}

/** Record a call's estimated token usage. */
function recordTokenUsage(tokens) {
  tokenLog.push({ timestamp: Date.now(), tokens });
}

// ── Cooldown management ──────────────────────────────────────────────

/**
 * Called by the caller (enrichArticle.js) when a Groq 429 is received.
 * Sets a cooldown period based on retry-after or a default backoff.
 * This cooldown affects ALL queued calls, not just the one that received it.
 */
function reportRateLimit(retryAfterMs) {
  const backoff = retryAfterMs != null && retryAfterMs > 0
    ? Math.min(retryAfterMs, 30000)   // cap at 30s — never stall ingestion
    : 10000;                            // default 10s if no retry-after
  const until = Date.now() + backoff;
  // Only extend, never shorten, an active cooldown
  if (until > cooldownUntil) {
    cooldownUntil = until;
  }
}

// ── Scheduler ────────────────────────────────────────────────────────

/**
 * Runs `task` (a function returning a promise) under the global limiter.
 * Resolves/rejects with whatever `task` resolves/rejects to; the internal
 * chain is kept alive regardless of outcome so one failure never stalls the
 * queue.
 *
 * Before dispatching, it:
 *   1. Waits for any active 429 cooldown to expire.
 *   2. Enforces minimum interval spacing.
 *   3. Checks rolling-window TPM and waits if necessary.
 */
function schedule(task) {
  const result = chain.then(async () => {
    const now = Date.now();

    // 1. Cooldown from a recent 429 — wait for it to expire
    if (cooldownUntil > now) {
      const cooldownWait = cooldownUntil - now;
      await sleep(cooldownWait);
    }

    // 2. Minimum interval spacing
    const gap = minIntervalMs();
    if (gap > 0) {
      const wait = gap - (Date.now() - lastRunAt);
      if (wait > 0) await sleep(wait);
    }

    // 3. TPM check — wait until the request fits within the rolling-window budget.
    //    Re-check after each wait because multiple queued calls can race.
    const limit = tpmLimit();
    const est = estTokensPerCall();
    while (true) {
      const now = Date.now();
      const currentUsage = recentTokenUsage(now);
      if (currentUsage + est <= limit) {
        break; // within budget
      }
      if (tokenLog.length === 0) {
        break; // log empty but still over limit — defensive, shouldn't happen
      }
      // Wait until the oldest entry expires from the 60s window
      const oldestTs = tokenLog[0].timestamp;
      const waitUntilExpiry = (oldestTs + 60000) - now;
      if (waitUntilExpiry <= 0) {
        // Oldest already expired; prune will remove it on next loop iteration
        continue;
      }
      await sleep(Math.min(waitUntilExpiry + 100, 60000)); // +100ms buffer
      // Loop repeats: prune + recalculate before proceeding
    }

    lastRunAt = Date.now();
    recordTokenUsage(est);

    return task();
  });

  // Swallow result/error on the chain itself so it never rejects for the next task.
  chain = result.then(() => undefined, () => undefined);
  return result;
}

/**
 * Reset internal state — exposed for tests only. Production code should
 * never call this.
 */
function _reset() {
  chain = Promise.resolve();
  lastRunAt = 0;
  tokenLog.length = 0;
  cooldownUntil = 0;
}

module.exports = { schedule, reportRateLimit, _reset };
