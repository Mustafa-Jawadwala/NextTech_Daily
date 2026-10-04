// Pure helpers for the "Original Article" section of the News Detail page.
// Everything here works from the article's REAL stored provider fields
// (content + description). Nothing is generated, padded, or substituted by
// AI text — if the provider gave us only a snippet, we say so.

// Provider truncation tail, e.g. "… [+1234 chars]" (display cleanup only).
const TRUNCATION_TAIL = /\s*[….]*\s*\[\+?\d[\d,]*\s*chars?\]\s*$/i;

// Below this many characters of publisher text we treat what we have as an
// excerpt, not a full article (a typical short news item is well above it).
export const FULL_ARTICLE_MIN_CHARS = 600;

const clean = (raw) => (typeof raw === "string" ? raw.replace(TRUNCATION_TAIL, "").trim() : "");

function toParagraphs(text, seen, out) {
  text
    .split(/\n{2,}|\r\n{2,}/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .forEach((p) => {
      const key = p.toLowerCase().slice(0, 80);
      if (seen.has(key)) return;
      seen.add(key);
      out.push(p);
    });
}

/**
 * Builds the original-article body from provider content/description.
 * Returns:
 *   paragraphs  - real publisher text only (may be empty)
 *   isFull      - true only when we plausibly hold the whole article
 *   status      - "full" | "excerpt" | "none"
 * There is deliberately NO fallback to the AI summary.
 */
export function buildOriginalArticle(article) {
  const rawContent = typeof article.content === "string" ? article.content : "";
  const content = clean(rawContent);
  const desc = clean(article.description);
  const truncated = TRUNCATION_TAIL.test(rawContent);

  const seen = new Set();
  const paragraphs = [];
  if (content) toParagraphs(content, seen, paragraphs);

  // The description is usually the first sentence of the content; add it only
  // when the content doesn't already cover it.
  if (desc && !content.toLowerCase().includes(desc.toLowerCase().slice(0, 60))) {
    toParagraphs(desc, seen, paragraphs);
  }

  if (paragraphs.length === 0) return { paragraphs, isFull: false, status: "none" };

  const total = paragraphs.join(" ").length;
  // The backend stores `content = raw.content || raw.description`, so content
  // identical to the description is just the snippet again.
  const sameAsDescription = !!desc && content.toLowerCase() === desc.toLowerCase();
  const isFull = !truncated && !sameAsDescription && total >= FULL_ARTICLE_MIN_CHARS;
  return { paragraphs, isFull, status: isFull ? "full" : "excerpt" };
}