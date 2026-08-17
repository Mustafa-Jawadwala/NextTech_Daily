const axios = require("axios");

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
 * Enriches one article via Gemini. Throws on any failure — callers should
 * catch and fall back gracefully (see server.js), never let one bad
 * article take down the whole /api/news response.
 */
async function enrichArticle({ title, description, source }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY not configured");

  const response = await axios.post(
    `${ENDPOINT}?key=${apiKey}`,
    {
      contents: [{ parts: [{ text: buildPrompt({ title, description, source }) }] }],
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0.3,
      },
    },
    { timeout: 15000 }
  );

  const raw = response.data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!raw) throw new Error("Gemini returned no content");

  const parsed = JSON.parse(stripJsonFences(raw));

  if (!CATEGORY_IDS.includes(parsed.category)) parsed.category = "world";
  if (!["positive", "negative", "neutral"].includes(parsed.sentiment)) parsed.sentiment = "neutral";

  return parsed;
}

module.exports = { enrichArticle, CATEGORY_IDS };
