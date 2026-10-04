const cache = require("./cache");
const groqNews = require("./groqNewsEnrichment");
const gemini = require("./gemini");
const nvidia = require("./nvidia");
const geminiLimiter = require("./geminiLimiter");
const groqNewsLimiter = require("./groqNewsLimiter");
const googleFactCheck = require("./googleFactCheck");
const { combineTrust } = require("./trustScore");

/**
 * Runs one normalized article (see providers/newsData.js for the
 * Article Schema) through the full pipeline:
 *
 *   1. Groq (PRIMARY) — category + summary + simplified explanation +
 *      sentiment + AI fact-check (server/services/groqNewsEnrichment.js,
 *      its OWN GROQ_NEWS_API_KEY / GROQ_NEWS_MODEL — isolated from the AI
 *      Assistant's Groq config).
 *   2. Gemini (SECONDARY) — only if Groq fails. Routed through a GLOBAL
 *      limiter (server/services/geminiLimiter.js) so concurrent feeds can
 *      never burst Gemini and trip its free-tier 429. Single attempt — no
 *      aggressive retry after a 429.
 *   3. NVIDIA Nemotron (TERTIARY) — only if both Groq and Gemini fail with a
 *      recoverable provider error (429, timeout, 5xx, network error,
 *      malformed response). Same enrichment contract as the others.
 *   4. Google Fact Check Tools (cross-check against published
 *      fact-checks) — logically separate from AI enrichment.
 *   5. Combined trust score.
 *
 * Cached by article id so a story seen on an earlier poll isn't
 * reprocessed.
 *
 * Takes only the normalized shape (title, description, source.name) —
 * no provider-specific field names — so this pipeline works unchanged
 * regardless of which news provider produced it.
 *
 * Never throws — on any failure it returns a degraded-but-HONEST result:
 * an uncategorized marker (category: null, enrichmentFailed: true) with no
 * fabricated summary/sentiment/trust. Critically it is NOT written to the
 * cache, so a story that failed only because all AI providers were briefly
 * unavailable is retried on a later poll rather than frozen as a fake
 * classification. A failed story must never be silently filed as "world".
 *
 * One ingestion attempt is: Groq → Gemini → NVIDIA → final failure state.
 * Each provider is tried at most once — no infinite retry loop between them.
 */
async function enrichArticle(article, id) {
  const cached = cache.get(id);
  if (cached) return cached;

  // Honest total-failure marker: uncategorized, explicitly flagged, and
  // carrying NO invented summary/explanation/sentiment/trust. Never "world".
  const fallback = {
    category: null,
    enrichmentFailed: true,
    summary: null,
    simpleExplanation: null,
    sentiment: null,
    whyItMatters: null,
    whatsConnected: null,
    marketImpact: null,
    trust: null,
  };

  const input = {
    title: article.title,
    description: article.description,
    source: article.source?.name,
  };

  let ai = null;

  // ── Step 1: Groq (primary) — routed through the GLOBAL limiter so
  // concurrent feeds can never burst the API and trip the org TPM limit. ──
  try {
    ai = await groqNewsLimiter.schedule(() => groqNews.enrichArticle(input));
  } catch (groqErr) {
    // Signal the limiter if this was a 429 so ALL queued calls wait
    if (groqErr.groqRateLimited) {
      groqNewsLimiter.reportRateLimit(groqErr.retryAfterMs);
    }
    console.warn(`[NextTech Daily] Groq (news) enrichment failed for "${article.title}":`, groqErr.message);
    console.log(`[NextTech Daily] Attempting Gemini (secondary) for "${article.title}"`);
  }

  // ── Step 2: Gemini (secondary) — only if Groq produced nothing ──
  // Serialized through the global limiter; a single attempt (the limiter
  // never retries, so a 429 is not immediately hammered).
  if (!ai) {
    try {
      ai = await geminiLimiter.schedule(() => gemini.enrichArticle(input));
    } catch (geminiErr) {
      console.warn(`[NextTech Daily] Gemini enrichment failed for "${article.title}":`, geminiErr.message);
      console.log(`[NextTech Daily] Attempting NVIDIA fallback for "${article.title}"`);
    }
  }

  // ── Step 3: NVIDIA (tertiary) — only if neither Groq nor Gemini succeeded ──
  if (!ai) {
    try {
      ai = await nvidia.enrichArticle(input);
      console.log(`[NextTech Daily] NVIDIA fallback succeeded for "${article.title}"`);
    } catch (nvidiaErr) {
      console.warn(`[NextTech Daily] NVIDIA fallback also failed for "${article.title}":`, nvidiaErr.message);
      // Do NOT cache the failure — the story stays retriable on a later poll.
      return fallback;
    }
  }

  // ── Step 3: Google Fact Check (logically separate from AI enrichment) ──
  let googleResult = null;
  try {
    googleResult = await googleFactCheck.searchClaims(article.title);
  } catch (err) {
    console.warn("[NextTech Daily] Google Fact Check step failed, continuing without it:", err.message);
  }

  const result = {
    category: ai.category,
    summary: ai.summary,
    simpleExplanation: ai.simpleExplanation,
    sentiment: ai.sentiment,
    // Optional grounded briefing fields — null when the model had nothing
    // honest to say (see cleanBriefingField in gemini.js / nvidia.js). The
    // detail page renders an explicit unavailable state rather than filler.
    whyItMatters: ai.whyItMatters ?? null,
    whatsConnected: ai.whatsConnected ?? null,
    marketImpact: ai.marketImpact ?? null,
    trust: combineTrust(ai.aiFactCheck, googleResult),
  };

  cache.set(id, result);
  return result;
}

module.exports = { enrichArticle };
