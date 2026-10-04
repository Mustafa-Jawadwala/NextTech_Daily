const axios = require("axios");
const dns = require("dns");
const https = require("https");
const { normalizeUrl } = require("../db/urlNormalizer");

// GNews exposes two v4 endpoints. `top-headlines` serves country/category feeds
// (broad national + technology coverage); `search` serves keyword queries with
// date sorting and field selection, which is what surfaces regional/local and
// public-institution stories that never reach the general headline feed.
const TOP_HEADLINES = "https://gnews.io/api/v4/top-headlines";
const SEARCH = "https://gnews.io/api/v4/search";

// ── IPv4 preference ──────────────────────────────────────────────────
// The GNews API server sometimes resolves to an IPv6 address (e.g.
// 2604:a880:400:d0::1a90:a001) that is unreachable from certain networks,
// causing intermittent `connect ETIMEDOUT` errors. Force DNS resolution to
// prefer IPv4 (family: 4) so Node never selects the unreachable IPv6 path.
// This does NOT hardcode an IP address — it still resolves via DNS, just
// preferring the A record over AAAA.
const ipv4Lookup = (hostname, options, callback) => {
  // dns.lookup signature: (hostname, options, callback)
  // Force family: 4 (IPv4) regardless of what the caller requested
  const opts = typeof options === "object" ? { ...options, family: 4 } : { family: 4 };
  return dns.lookup(hostname, opts, callback);
};

const httpsAgent = new https.Agent({
  keepAlive: true,
  lookup: ipv4Lookup,
});

// ── Bounded retry for transient network errors ───────────────────────
// Only transient connection errors are retried — never permanent HTTP 4xx
// (invalid API key, bad request, etc.). Exponential backoff with jitter.
const GNEWS_MAX_RETRIES = 2;
const GNEWS_RETRY_BASE_MS = 1500;
const TRANSIENT_CODES = new Set([
  "ETIMEDOUT", "ECONNRESET", "ECONNREFUSED", "ENETUNREACH",
  "ENOTFOUND", "EAI_AGAIN", "EPIPE", "EHOSTUNREACH",
]);

const sleep = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

function isTransientNetworkError(err) {
  // No HTTP response at all — pure network/DNS/TLS failure
  if (!err.response && err.code && TRANSIENT_CODES.has(err.code)) return true;
  // Axios timeout (ECONNABORTED with "timeout" in message)
  if (err.code === "ECONNABORTED" && /timeout/i.test(err.message)) return true;
  // HTTP 5xx from GNews (server-side transient)
  const status = err.response?.status;
  if (typeof status === "number" && status >= 500 && status < 600) return true;
  return false;
}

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
 *
 * Endpoint is chosen by `params.endpoint`:
 *   - "search"        -> https://gnews.io/api/v4/search  (keyword q, sortby,
 *                        field selection, date range). Used for targeted
 *                        regional / public-institution discovery.
 *   - "top-headlines" -> https://gnews.io/api/v4/top-headlines (default;
 *                        country/category feeds). Preserves prior behaviour.
 *
 * Supported params: language, country, category, keyword/q, sortby, in, from,
 * to, max. Unknown params are ignored. This is additive — callers that pass
 * only {country, category, keyword, language} keep hitting top-headlines exactly
 * as before.
 *
 * Network resilience: transient connection errors (ETIMEDOUT, ECONNRESET, etc.)
 * are retried with bounded exponential backoff. Permanent HTTP 4xx errors
 * (invalid API key, bad request) are NOT retried — they fail immediately.
 */
async function fetchArticles(params = {}) {
  const apiKey = process.env.GNEWS_API_KEY;
  if (!apiKey) throw new Error("GNEWS_API_KEY not configured");

  const useSearch = params.endpoint === "search";
  const endpoint = useSearch ? SEARCH : TOP_HEADLINES;

  const requestParams = {
    apikey: apiKey,
    lang: params.language || "en",
  };

  // Keyword: `q` on both endpoints. Search requires a query; top-headlines
  // treats it as an optional in-feed filter (existing behaviour).
  const query = params.q || params.keyword;
  if (query) requestParams.q = query;

  if (params.country) requestParams.country = params.country;
  // `category` is only valid on top-headlines; ignore it for search.
  if (params.category && !useSearch) requestParams.category = params.category;

  // Search-only refinements. sortby=publishedAt is what makes local coverage
  // fresh (most recent first) rather than relevance-ranked.
  if (useSearch) {
    if (params.sortby) requestParams.sortby = params.sortby;
    if (params.in) requestParams.in = params.in;
    if (params.from) requestParams.from = params.from;
    if (params.to) requestParams.to = params.to;
  }

  // `max` is honoured on both endpoints (subject to the account's plan cap).
  if (params.max) requestParams.max = params.max;

  const axiosConfig = {
    params: requestParams,
    timeout: 30000,
    httpsAgent,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    }
  };

  let lastErr;
  for (let attempt = 0; attempt <= GNEWS_MAX_RETRIES; attempt++) {
    try {
      const response = await axios.get(endpoint, axiosConfig);
      const rawArticles = response.data?.articles || [];
      return rawArticles.map(normalize);
    } catch (err) {
      lastErr = err;
      // Permanent HTTP 4xx — never retry (invalid key, bad request, etc.)
      const status = err.response?.status;
      if (typeof status === "number" && status >= 400 && status < 500) {
        throw err;
      }
      // Only retry transient network/connection errors
      if (!isTransientNetworkError(err) || attempt === GNEWS_MAX_RETRIES) {
        throw err;
      }
      const backoff = GNEWS_RETRY_BASE_MS * (2 ** attempt);
      console.warn(
        `[NextTech Daily] GNews transient error (${err.code || err.message}), ` +
        `retry ${attempt + 1}/${GNEWS_MAX_RETRIES} in ${backoff}ms`
      );
      await sleep(backoff);
    }
  }

  // Unreachable — loop always returns or throws
  throw lastErr;
}

module.exports = { fetchArticles, normalize };

