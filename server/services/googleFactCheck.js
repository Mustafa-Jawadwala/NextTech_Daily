const axios = require("axios");

const ENDPOINT = "https://factchecktools.googleapis.com/v1alpha1/claims:search";

/**
 * Google's fact-checkers each use their own rating scale ("False", "Pants
 * on Fire", "Mostly True", "Correct", ...) — there's no single standard.
 * This is a best-effort heuristic mapping to a 0-100 scale. Ratings we
 * don't recognize are skipped rather than guessed at.
 */
function ratingToScore(ratingText) {
  if (!ratingText) return null;
  const t = ratingText.toLowerCase();

  if (/half|mixture|partly true|partially true|unproven/.test(t)) return 50;
  if (/mostly false|misleading|exaggerat/.test(t)) return 25;
  if (/false|incorrect|pants on fire|fake|hoax/.test(t)) return 5;
  if (/mostly true|largely true/.test(t)) return 80;
  if (/true|correct|accurate|verified/.test(t)) return 95;

  return null;
}

/**
 * Searches Google's Fact Check Tools index for claims matching the given
 * query text (typically an article headline). Returns null if no
 * configured key, no matches, or no ratings could be interpreted — callers
 * should treat null as "no external fact-check available," not an error.
 */
async function searchClaims(query) {
  const apiKey = process.env.GOOGLE_FACTCHECK_API_KEY;
  if (!apiKey) return null;

  try {
    const response = await axios.get(ENDPOINT, {
      params: { query, key: apiKey, languageCode: "en" },
      timeout: 10000,
    });

    const claims = response.data?.claims || [];
    const matches = [];
    const scores = [];

    for (const claim of claims.slice(0, 5)) {
      for (const review of claim.claimReview || []) {
        const score = ratingToScore(review.textualRating);
        matches.push({
          publisher: review.publisher?.name || "Unknown publisher",
          rating: review.textualRating || "Unrated",
          url: review.url,
        });
        if (score !== null) scores.push(score);
      }
    }

    if (scores.length === 0) return null;

    const averageScore = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
    return { score: averageScore, matches };
  } catch (err) {
    console.warn("[NewsMind] Google Fact Check lookup failed:", err.message);
    return null;
  }
}

module.exports = { searchClaims, ratingToScore };
