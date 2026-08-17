/**
 * Combines Gemini's AI fact-check score with Google Fact Check Tools'
 * score (when a real published fact-check was found) into one verdict.
 * Google's score is weighted higher when available, since it reflects
 * actual human fact-checkers rather than a model's best guess.
 */
function combineTrust(aiFactCheck, googleResult) {
  const aiScore = aiFactCheck?.score ?? 50;

  if (googleResult) {
    const finalScore = Math.round(googleResult.score * 0.6 + aiScore * 0.4);
    return {
      score: finalScore,
      label: labelFor(finalScore),
      source: "ai+google",
      aiVerdict: aiFactCheck?.verdict || "unverified",
      aiReasoning: aiFactCheck?.reasoning || "",
      googleMatches: googleResult.matches,
    };
  }

  return {
    score: aiScore,
    label: labelFor(aiScore),
    source: "ai-only",
    aiVerdict: aiFactCheck?.verdict || "unverified",
    aiReasoning: aiFactCheck?.reasoning || "",
    googleMatches: [],
  };
}

function labelFor(score) {
  if (score >= 75) return "Verified";
  if (score >= 50) return "Likely Accurate";
  if (score >= 30) return "Unverified";
  return "Disputed";
}

module.exports = { combineTrust };
