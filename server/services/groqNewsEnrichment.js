const axios = require("axios");

/**
 * Groq NEWS ENRICHMENT provider — the PRIMARY AI enricher for the
 * ingestion pipeline (server/services/enrichArticle.js).
 *
 * DELIBERATELY SEPARATE from the AI Assistant's Groq integration
 * (server/services/assistant.js). This file reads its OWN environment
 * variables (GROQ_NEWS_API_KEY / GROQ_NEWS_MODEL), has its OWN client,
 * prompt, error handling, retry/backoff policy and tests. Nothing here is
 * shared with the assistant, so changing the assistant's Groq config can
 * never affect news enrichment and vice-versa.
 *
 * Returns the SAME normalized enrichment shape as gemini.js / nvidia.js —
 * it is a drop-in primary provider for the existing contract, not a new
 * schema. Throws on any failure so the orchestrator can fall back to
 * Gemini, then NVIDIA.
 */

const GROQ_NEWS_ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";
const MODEL = process.env.GROQ_NEWS_MODEL || "openai/gpt-oss-120b";

// Bounded retry policy — never retry indefinitely, never hang ingestion.
// Only transient failures (429 / 5xx / network / timeout) are retried; a
// malformed or schema-invalid response fails fast to the next provider.
const MAX_RETRIES = Number(process.env.GROQ_NEWS_MAX_RETRIES) || 1;
const REQUEST_TIMEOUT_MS = Number(process.env.GROQ_NEWS_TIMEOUT_MS) || 20000;
const RETRY_BASE_MS = Number.isFinite(Number(process.env.GROQ_NEWS_RETRY_BASE_MS))
  ? Number(process.env.GROQ_NEWS_RETRY_BASE_MS)
  : 500;
const RETRY_MAX_MS = Number.isFinite(Number(process.env.GROQ_NEWS_RETRY_MAX_MS))
  ? Number(process.env.GROQ_NEWS_RETRY_MAX_MS)
  : 4000;

// Keep this in sync with server/services/gemini.js CATEGORY_IDS.
const CATEGORY_IDS = ["world", "ai", "tech", "business", "science", "health", "sports", "politics", "climate"];

const sleep = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

/**
 * Same provider-agnostic enrichment prompt as gemini.js / nvidia.js — it
 * describes the desired JSON output, not a model-specific capability.
 */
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
 * Normalizes an optional structured-briefing field to real prose or a true
 * null — mirrors the helper in gemini.js / nvidia.js so all providers apply
 * identical grounding gates.
 */
function cleanBriefingField(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^(null|n\/?a|none|not applicable|unknown)\.?$/i.test(trimmed)) return null;
  return trimmed;
}

/**
 * Builds a secret-free, single-line description of a failure for logs. Never
 * includes the Authorization header or the API key — only HTTP status, the
 * provider error code/type, and a short message.
 */
function describeGroqError(err) {
  const status = err?.response?.status;
  const data = err?.response?.data;
  const apiCode = data?.error?.code || data?.error?.type;
  const apiMsg = data?.error?.message;
  if (status) {
    return `HTTP ${status}${apiCode ? ` ${apiCode}` : ""}: ${apiMsg || err.message}`;
  }
  if (err?.code) return `${err.code}: ${err.message}`;
  return err?.message || "unknown error";
}

/**
 * Reads a `retry-after` hint (seconds) from the response headers when the
 * provider supplies one on a 429, capped so a hostile/huge value can never
 * stall ingestion. Returns null when no usable hint is present.
 */
function parseRetryAfterMs(headers) {
  const raw = headers?.["retry-after"] ?? headers?.["Retry-After"];
  if (raw == null) return null;
  const seconds = Number(raw);
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  return Math.min(seconds * 1000, RETRY_MAX_MS);
}

/**
 * Validates and normalizes the model's JSON into the enrichment contract.
 * Rejects (throws) when substantive content is missing so the orchestrator
 * falls back to Gemini — malformed output is NEVER treated as success.
 * Category/sentiment are normalized to safe defaults (same convention as
 * gemini.js / nvidia.js); this does not weaken validation of the required
 * summary / simpleExplanation fields.
 */
function validateAndNormalize(parsed) {
  if (!parsed || typeof parsed !== "object") {
    throw new Error("Groq (news) returned a non-object payload");
  }

  const summary = typeof parsed.summary === "string" ? parsed.summary.trim() : "";
  const simpleExplanation =
    typeof parsed.simpleExplanation === "string" ? parsed.simpleExplanation.trim() : "";
  if (!summary) throw new Error("Groq (news) response missing required field: summary");
  if (!simpleExplanation) {
    throw new Error("Groq (news) response missing required field: simpleExplanation");
  }

  const category = CATEGORY_IDS.includes(parsed.category) ? parsed.category : "world";
  const sentiment = ["positive", "negative", "neutral"].includes(parsed.sentiment)
    ? parsed.sentiment
    : "neutral";

  const fc = parsed.aiFactCheck && typeof parsed.aiFactCheck === "object" ? parsed.aiFactCheck : {};
  const verdict = ["likely-accurate", "unverified", "disputed", "misleading"].includes(fc.verdict)
    ? fc.verdict
    : "unverified";
  let score = Number(fc.score);
  score = Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : 50;

  return {
    category,
    summary,
    simpleExplanation,
    sentiment,
    whyItMatters: cleanBriefingField(parsed.whyItMatters),
    whatsConnected: cleanBriefingField(parsed.whatsConnected),
    marketImpact: cleanBriefingField(parsed.marketImpact),
    aiFactCheck: {
      verdict,
      score,
      reasoning:
        typeof fc.reasoning === "string" && fc.reasoning.trim()
          ? fc.reasoning.trim()
          : "No reasoning provided.",
    },
  };
}

function isRetryable(err) {
  const status = err?.response?.status;
  if (status === 429) return true;
  if (typeof status === "number" && status >= 500 && status < 600) return true;
  // Network / timeout: no HTTP response at all.
  if (!err?.response) return true;
  return false;
}

async function callGroqNews(apiKey, prompt) {
  const response = await axios.post(
    GROQ_NEWS_ENDPOINT,
    {
      model: MODEL,
      messages: [{ role: "user", content: prompt }],
      temperature: 0.3,
      max_tokens: 512,
      response_format: { type: "json_object" },
    },
    {
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      timeout: REQUEST_TIMEOUT_MS,
    }
  );

  const raw = response?.data?.choices?.[0]?.message?.content;
  if (!raw || typeof raw !== "string") {
    // Deterministic bad output — do not retry, fail fast to the next provider.
    const e = new Error("Groq (news) returned no message content");
    e.nonRetryable = true;
    throw e;
  }

  let parsed;
  try {
    parsed = JSON.parse(stripJsonFences(raw));
  } catch {
    const e = new Error("Groq (news) returned malformed JSON");
    e.nonRetryable = true;
    throw e;
  }
  try {
    return validateAndNormalize(parsed);
  } catch (e) {
    // A schema-invalid payload is a deterministic failure — never retry it,
    // fail fast to the next provider.
    e.nonRetryable = true;
    throw e;
  }
}

/**
 * PRIMARY news enrichment. Reads GROQ_NEWS_API_KEY at call time (never cached
 * at module load, so tests and runtime config stay independent of the
 * assistant). Throws on missing key or exhausted retries so enrichArticle.js
 * can fall back to Gemini.
 */
async function enrichArticle({ title, description, source }) {
  const apiKey = process.env.GROQ_NEWS_API_KEY;
  if (!apiKey) {
    // Missing/invalid key is a configuration failure — do not retry.
    throw new Error("GROQ_NEWS_API_KEY is not configured");
  }

  const prompt = buildPrompt({ title, description, source });
  let lastErr;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      return await callGroqNews(apiKey, prompt);
    } catch (err) {
      lastErr = err;
      const retryable = !err.nonRetryable && isRetryable(err);
      if (!retryable || attempt === MAX_RETRIES) {
        const wrapped = new Error(`Groq (news) enrichment failed: ${describeGroqError(err)}`);
        // Tag 429s so the global limiter (groqNewsLimiter.js) can apply
        // cooldown to ALL queued calls, not just this one.
        if (err?.response?.status === 429) {
          wrapped.groqRateLimited = true;
          wrapped.retryAfterMs = parseRetryAfterMs(err?.response?.headers);
        }
        throw wrapped;
      }
      const retryAfter = parseRetryAfterMs(err?.response?.headers);
      const backoff = retryAfter != null
        ? retryAfter
        : Math.min(RETRY_BASE_MS * 2 ** attempt, RETRY_MAX_MS);
      await sleep(backoff);
    }
  }

  // Unreachable (the loop always returns or throws), but keep it honest.
  throw new Error(`Groq (news) enrichment failed: ${describeGroqError(lastErr)}`);
}

module.exports = { enrichArticle, CATEGORY_IDS };
