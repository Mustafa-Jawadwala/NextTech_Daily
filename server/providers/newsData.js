const axios = require("axios");
const { normalizeUrl } = require("../db/urlNormalizer");

const ENDPOINT = "https://newsdata.io/api/1/latest";

/**
 * Maps one raw newsdata.io article into NextTech Daily's internal,
 * provider-agnostic Article Schema:
 *
 *   { id, title, description, content, url, image, publishedAt,
 *     source: { id, name, url, country } }
 *
 * This function is the ONLY place in the backend that should know
 * newsdata.io's field names (article_id, pubDate, image_url, ...).
 * Everything downstream — enrichArticle, Gemini, Google Fact Check,
 * trust scoring, the /api/news response, and the React frontend —
 * works from the normalized shape above, regardless of which provider
 * produced it.
 *
 * `url` is always the real source article link (newsdata.io's `link`
 * field) — never a placeholder — so the frontend can open the
 * original article. Validated as an absolute http(s) URL (see
 * isAbsoluteHttpUrl below); anything else becomes `null` rather than
 * a value that renders but silently fails to open correctly.
 */
/**
 * True only for a well-formed absolute http(s) URL. Used to guard
 * `url` below — a relative or protocol-less string would still be
 * "truthy" and pass a naive `raw.link || null` check, but rendered as
 * `<a href={...}>` on the frontend, a non-absolute value resolves
 * relative to the current page instead of opening the original
 * article, which looks like the link "doesn't work" with no error
 * anywhere. Better to store `null` (frontend already hides the link
 * cleanly when there's no url) than a value that looks present but
 * doesn't actually work.
 */
function isAbsoluteHttpUrl(value) {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function normalize(raw, index) {
  const rawUrl = isAbsoluteHttpUrl(raw.link) ? raw.link : null;
  return {
    id: raw.article_id || raw.link || `newsdata-${index}`,
    title: raw.title || "Untitled",
    description: raw.description || "",
    content: raw.content || raw.description || "",
    url: rawUrl,
    normalizedUrl: rawUrl ? normalizeUrl(rawUrl) : null,
    image: raw.image_url || null,
    publishedAt: raw.pubDate || new Date().toISOString(),
    source: {
      id: raw.source_id || null,
      name: raw.source_name || "Unknown Source",
      url: raw.source_url || null,
      country: raw.country?.[0]?.toUpperCase() || "US",
    },
  };
}

/**
 * Fetches the latest articles from newsdata.io and returns them already
 * normalized to the internal Article Schema. Throws on a missing key or
 * a network/API failure — the caller (server.js) decides how to degrade
 * the /api/news response.
 */
async function fetchArticles(params = {}) {
  const apiKey = process.env.NEWSDATA_API_KEY;
  if (!apiKey) throw new Error("NEWSDATA_API_KEY not configured");

  const requestParams = {
    apikey: apiKey,
    language: params.language || "en",
  };
  if (params.country) requestParams.country = params.country;
  if (params.category) requestParams.category = params.category;
  if (params.keyword) requestParams.keyword = params.keyword;

  const response = await axios.get(ENDPOINT, {
    params: requestParams,
    timeout: 30000,
  });

  const rawArticles = response.data?.results || [];
  return rawArticles.map(normalize);
}

module.exports = { fetchArticles, normalize };
