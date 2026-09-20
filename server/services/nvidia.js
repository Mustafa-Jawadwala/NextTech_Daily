const axios = require("axios");

const ENDPOINT = process.env.NVIDIA_BASE_URL || "https://integrate.api.nvidia.com/v1";
const MODEL = process.env.NVIDIA_MODEL || "nvidia/nemotron-3-super-120b-a12b";

// Keep this in sync with server/services/gemini.js CATEGORY_IDS.
const CATEGORY_IDS = ["world", "ai", "tech", "business", "science", "health", "sports", "politics", "climate"];

/**
 * Same enrichment prompt as Gemini — the prompt is provider-agnostic
 * (just describes the desired JSON output). Both models respond to
 * the same instruction because it describes the output schema, not
 * a model-specific capability.
 */
function buildPrompt({ title, description, source }) {
  return `You are a news analysis engine for a news app. Given one article's headline and description, return ONLY a JSON object (no markdown fences, no commentary) with this exact shape:

{
  "category": one of ${JSON.stringify(CATEGORY_IDS)} — pick the single best fit,
  "summary": a neutral 2-sentence AI summary of the article,
  "simpleExplanation": the same story explained in plain language a 15-year-old would understand, 2-3 sentences, no jargon,
  "sentiment": one of "positive", "negative", "neutral" — the overall tone of the news itself (not your opinion),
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
 * Enriches one article via NVIDIA Nemotron (OpenAI-compatible API).
 * Throws on any failure — callers should catch and handle gracefully.
 */
async function enrichArticle({ title, description, source }) {
  const apiKey = process.env.NVIDIA_API_KEY;
  if (!apiKey) throw new Error("NVIDIA_API_KEY not configured");

  const response = await axios.post(
    `${ENDPOINT}/chat/completions`,
    {
      model: MODEL,
      messages: [{ role: "user", content: buildPrompt({ title, description, source }) }],
      temperature: 0.3,
      response_format: { type: "json_object" },
    },
    {
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      timeout: 30000,
    }
  );

  const raw = response.data?.choices?.[0]?.message?.content;
  if (!raw) throw new Error("NVIDIA returned no content");

  const parsed = JSON.parse(stripJsonFences(raw));

  // Validate and normalize fields to match the existing enrichment schema.
  if (!CATEGORY_IDS.includes(parsed.category)) parsed.category = "world";
  if (!["positive", "negative", "neutral"].includes(parsed.sentiment)) parsed.sentiment = "neutral";
  if (!parsed.aiFactCheck || typeof parsed.aiFactCheck !== "object") {
    parsed.aiFactCheck = { verdict: "unverified", score: 50, reasoning: "NVIDIA did not return a valid fact-check assessment." };
  }

  return parsed;
}

module.exports = { enrichArticle, CATEGORY_IDS };
