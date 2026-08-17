import Icon from "./Icon";

const TIER_ICON = {
  Verified: "shield-check",
  "Likely Accurate": "shield-check",
  Unverified: "shield",
  Disputed: "shield-alert",
};

const TIER_TONE = {
  Verified: "positive",
  "Likely Accurate": "positive",
  Unverified: "neutral",
  Disputed: "negative",
};

/**
 * Renders nothing for mock/curated articles (no trust field — they were
 * never run through the fact-check pipeline). Only live, API-fetched
 * articles carry a trust object.
 */
export default function TrustBadge({ trust, compact = false }) {
  if (!trust) return null;

  const tone = TIER_TONE[trust.label] || "neutral";
  const icon = TIER_ICON[trust.label] || "shield";

  return (
    <span className="badge-trust" data-tone={tone} title={trust.aiReasoning || undefined}>
      <Icon name={icon} />
      {trust.label}
      {!compact && <span className="badge-trust__score">{trust.score}</span>}
    </span>
  );
}
