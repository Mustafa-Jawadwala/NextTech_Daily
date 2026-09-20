const cache = require("./cache");
const gemini = require("./gemini");
const nvidia = require("./nvidia");
const googleFactCheck = require("./googleFactCheck");
const { combineTrust } = require("./trustScore");

/**
 * Runs one normalized article (see providers/newsData.js for the
 * Article Schema) through the full pipeline:
 *
 *   1. Gemini (PRIMARY) — category + summary + simplified explanation +
 *      sentiment + AI fact-check
 *   2. NVIDIA Nemotron (FALLBACK) — only if Gemini fails with a
 *      recoverable provider error (429, timeout, 5xx, network error,
 *      malformed response). Same enrichment contract as Gemini.
 *   3. Google Fact Check Tools (cross-check against published
 *      fact-checks) — logically separate from AI enrichment.
 *   4. Combined trust score.
 *
 * Cached by article id so a story seen on an earlier poll isn't
 * reprocessed.
 *
 * Takes only the normalized shape (title, description, source.name) —
 * no provider-specific field names — so this pipeline works unchanged
 * regardless of which news provider produced it.
 *
 * Never throws — on any failure it returns a degraded-but-honest result
 * (raw description as the summary, "unverified" trust) so one bad
 * article never breaks the rest of the feed.
 *
 * One ingestion attempt is: Gemini → NVIDIA → final failure state.
 * No infinite retry loop between providers.
 */
async function enrichArticle(article, id) {
  const cached = cache.get(id);
  if (cached) return cached;

  const fallback = {
    category: "world",
    summary: article.description || "AI summary is not available for this story.",
    simpleExplanation: article.description || "A simplified explanation is not available for this story.",
    sentiment: "neutral",
    trust: {
      score: 50,
      label: "Unverified",
      source: "unavailable",
      aiVerdict: "unverified",
      aiReasoning: "AI analysis is not configured or the request failed.",
      googleMatches: [],
    },
  };

  // ── Step 1: Try Gemini (primary) ──
  let ai;
  try {
    ai = await gemini.enrichArticle({
      title: article.title,
      description: article.description,
      source: article.source?.name,
    });
  } catch (err) {
    // ── Step 2: Gemini failed → try NVIDIA (fallback) ──
    console.warn(`[NextTech Daily] Gemini enrichment failed for "${article.title}":`, err.message);
    console.log(`[NextTech Daily] Attempting NVIDIA fallback for "${article.title}"`);

    try {
      ai = await nvidia.enrichArticle({
        title: article.title,
        description: article.description,
        source: article.source?.name,
      });
      console.log(`[NextTech Daily] NVIDIA fallback succeeded for "${article.title}"`);
    } catch (nvidiaErr) {
      console.warn(`[NextTech Daily] NVIDIA fallback also failed for "${article.title}":`, nvidiaErr.message);
      cache.set(id, fallback);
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
    trust: combineTrust(ai.aiFactCheck, googleResult),
  };

  cache.set(id, result);
  return result;
}

module.exports = { enrichArticle };
