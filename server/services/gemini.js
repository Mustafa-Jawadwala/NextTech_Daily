const axios = require("axios");

// Default model for enrichment. "gemini-3.5-flash-lite" is verified working
// against the Generative Language API (returns HTTP 200). Override with the
// GEMINI_MODEL env var to use a different generateContent-capable model.
const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;

// Keep this in sync with src/data/mockData.js CATEGORIES ids on the frontend.
const CATEGORY_IDS = ["world", "ai", "tech", "business", "science", "health", "sports", "politics", "climate"];

function buildPrompt({ title, description, source }) {
  return `You are a news analysis engine for a news app. Given one article's headline and description, return ONLY a JSON object (no markdown fences, no commentary) with this exact shape:

{
  "category": one of ${JSON.stringify(CATEGORY_IDS)} — pick the single best fit,
  "summary": a neutral 2-sentence AI summary of the article,
  "simpleExplanation": the same story explained in plain language a 15-year-old would understand, 2-3 sentences, no jargon,
  "sentiment": one of "positive", "negative", "neutral" — the overall tone of the news itself (not your opinion),
  "whyItMatters": 2 short sentences on why this story matters — its significance and stakes — grounded ONLY in the article, or null if the description is too thin to say anything specific without speculating,
  "whatsConnected": 1-2 sentences naming the broader trend, sector, or ongoing developments this story connects to, grounded in the article, or null if there is no clear connection to state without inventing one,
  "marketImpact": 1-2 sentences on the concrete market or technology impact (companies, sectors, products, or markets affected), or null if this story has no meaningful market or technology impact,
  "aiFactCheck": {
    "verdict": one of "likely-accurate", "unverified", "disputed", "misleading" — your assessment based only on internal consistency, plausibility, and whether claims are specific/sourced vs vague,
    "score": integer 0-100 — your confidence the article's claims are accurate,
    "reasoning": one short sentence explaining the verdict
  }
}

Article source: ${source || "unknown"}
Headline: ${title}
Description: ${description || "(no description provided)"}`;
}

function stripJsonFences(text) {
  return text
    .trim()
    .replace(/^```(json)?/i, "")
    .replace(/```$/, "")
    .trim();
}

/**
 * Normalizes an optional structured-briefing field (whyItMatters,
 * whatsConnected, marketImpact) to real prose or a true null. Models
 * frequently answer "not applicable" fields with a literal "null",
 * "N/A", "none", or an empty string rather than a JSON null — treat
 * all of those as "no honest answer available" so the UI never renders
 * a placeholder as if it were real analysis.
 */
function cleanBriefingField(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^(null|n\/?a|none|not applicable|unknown)\.?$/i.test(trimmed)) return null;
  return trimmed;
}

/**
 * Builds a concise, SECRET-FREE description of a Gemini request failure for
 * logs. Surfaces the HTTP status plus Google's structured error status/message
 * (e.g. "403 PERMISSION_DENIED: Requests to this API ... are blocked.") when
 * present, or the network error code (ETIMEDOUT / ECONNRESET / ENOTFOUND)
 * otherwise. NEVER includes the request URL or the API key — the caller logs
 * this string before falling back to NVIDIA, so a blocked key, an invalid
 * model, a 429 quota hit and a timeout are each distinguishable in the logs.
 */
function describeGeminiError(err) {
  const status = err.response?.status;
  const apiError = err.response?.data?.error;
  if (status && apiError) {
    return `HTTP ${status} ${apiError.status || ""}: ${apiError.message || ""}`.trim();
  }
  if (status) return `HTTP ${status}`;
  if (err.code) return err.code;
  return err.message || "unknown error";
}

/**
 * 
 * Enriches one article via Gemini. Throws on any failure — callers should
 * catch and fall back gracefully (see server.js), never let one bad
 * article take down the whole /api/news response.
 */
async function enrichArticle({ title, description, source }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY not configured");

  let response;
  try {
    response = await axios.post(
      ENDPOINT,
      {
        contents: [{ parts: [{ text: buildPrompt({ title, description, source }) }] }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.3,
        },
      },
      {
        // Authenticate via header, never a `?key=` query param, so the API key
        // can never leak into a logged request URL or axios error.config.url.
        headers: { "x-goog-api-key": apiKey },
        timeout: 15000,
      }
    );
  } catch (err) {
    // Re-throw with the ACTUAL API failure instead of axios's opaque
    // "Request failed with status code N" (which hid, for months, that the
    // configured key is blocked from the Generative Language API).
    throw new Error(`Gemini API request failed: ${describeGeminiError(err)}`);
  }

  const raw = response.data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!raw) throw new Error("Gemini returned no content");

  const parsed = JSON.parse(stripJsonFences(raw));

  if (!CATEGORY_IDS.includes(parsed.category)) parsed.category = "world";
  if (!["positive", "negative", "neutral"].includes(parsed.sentiment)) parsed.sentiment = "neutral";
  // The structured briefing fields are optional and grounding-gated: keep only
  // real, non-empty prose and normalize the model's "no answer" placeholders
  // (null / "N/A" / "none") to a true null so the UI shows an honest
  // unavailable state instead of fabricated or filler text.
  parsed.whyItMatters = cleanBriefingField(parsed.whyItMatters);
  parsed.whatsConnected = cleanBriefingField(parsed.whatsConnected);
  parsed.marketImpact = cleanBriefingField(parsed.marketImpact);

  return parsed;
}

module.exports = { enrichArticle, CATEGORY_IDS };
