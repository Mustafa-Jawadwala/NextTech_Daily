const axios = require("axios");
const { normalizeUrl } = require("../db/urlNormalizer");

const ENDPOINT = "https://gnews.io/api/v4/top-headlines";

/**
 * Maps one raw gnews.io article into NextTech Daily's internal,
 * provider-agnostic Article Schema:
 *
 *   { id, title, description, content, url, image, publishedAt,
 *     source: { id, name, url, country } }
 */
function normalize(raw, index) {
  const rawUrl = raw.url || null;
  // Ensure we only store absolute http(s) URLs
  const validatedUrl = (rawUrl && (rawUrl.startsWith("http://") || rawUrl.startsWith("https://"))) ? rawUrl : null;

  // GNews source can be an object (standard) or an array (rare/legacy)
  const sourceData = Array.isArray(raw.source) ? raw.source[0] : raw.source;

  return {
    // GNews doesn't provide a unique article_id; we use the URL as the primary ID
    id: validatedUrl || `gnews-${index}-${Date.now()}`,
    title: raw.title || "Untitled",
    description: raw.description || "",
    content: raw.content || raw.description || "",
    url: validatedUrl,
    normalizedUrl: validatedUrl ? normalizeUrl(validatedUrl) : null,
    image: raw.image || null,
    publishedAt: raw.publishedAt || new Date().toISOString(),
    source: {
      id: sourceData?.name?.toLowerCase().replace(/\s+/g, "_") || "unknown",
      name: sourceData?.name || "Unknown Source",
      url: sourceData?.url || null,
      country: sourceData?.country || "US",
    },
  };
}

/**
 * Fetches the latest articles from gnews.io and returns them already
 * normalized to the internal Article Schema.
 */
async function fetchArticles(params = {}) {
  const apiKey = process.env.GNEWS_API_KEY;
  if (!apiKey) throw new Error("GNEWS_API_KEY not configured");

  const requestParams = {
    token: apiKey,
    lang: params.language || "en",
  };
  if (params.country) requestParams.country = params.country;
  if (params.category) requestParams.category = params.category;
  if (params.keyword) requestParams.q = params.keyword;

  const response = await axios.get(ENDPOINT, {
    params: requestParams,
    timeout: 30000,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    }
  });

  const rawArticles = response.data?.articles || [];
  return rawArticles.map(normalize);
}

module.exports = { fetchArticles, normalize };
