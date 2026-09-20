/**
 * URL normalization utilities for deduplication.
 *
 * Raw URLs from news providers often carry tracking parameters,
 * www prefixes, fragments, or inconsistent casing that make
 * the exact same article look like two different stories.
 * Normalizing URLs before comparison lets us catch these
 * near-duplicate cases reliably.
 *
 * Tracking parameters removed (in order):
 *   utm_*, fbclid, gclid, gclsrc, dclid, msclkid,
 *   li_fat_id, twclid, pi_vs_id, icid, hsa_acc,
 *   hsa_cam, hsa_grp, hsa_ad, hsa_src, hsa_tgt, hsa_kw,
 *   hsa_mt, hsa_net, hsa_ver, olici, olink
 *
 * This is NOT for display — never ship a normalized URL to
 * the frontend as the article link. Only used for internal
 * deduplication comparisons.
 */

const TRACKING_PARAMS = new Set([
  "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
  "utm_id", "utm_source_platform", "utm_creative_format", "utm_placement",
  "fbclid", "gclid", "gclsrc", "dclid", "msclkid",
  "li_fat_id", "twclid", "pi_vs_id", "icid", "hsa_acc",
  "hsa_cam", "hsa_grp", "hsa_ad", "hsa_src", "hsa_tgt", "hsa_kw",
  "hsa_mt", "hsa_net", "hsa_ver", "olici", "olink",
]);

/** Remove common tracking query parameters from a URL. */
function stripTrackingParams(url) {
  try {
    const parsed = new URL(url);
    // Collect keys first — deleting from searchParams while iterating
    // its live iterator can skip entries (known URLSearchParams behavior).
    const keys = [...parsed.searchParams.keys()];
    for (const key of keys) {
      if (TRACKING_PARAMS.has(key.toLowerCase())) {
        parsed.searchParams.delete(key);
      }
    }
    return parsed.toString();
  } catch {
    return url;
  }
}

/** Remove fragment identifier (#section) from URL. */
function stripFragment(url) {
  try {
    const parsed = new URL(url);
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return url;
  }
}

/** Normalize www vs non-www (prefer non-www). */
function normalizeWww(url) {
  try {
    const parsed = new URL(url);
    if (parsed.hostname.startsWith("www.")) {
      parsed.hostname = parsed.hostname.slice(4);
    }
    return parsed.toString();
  } catch {
    return url;
  }
}

/** Remove trailing slash from path (root path / is kept). */
function normalizeTrailingSlash(url) {
  try {
    const parsed = new URL(url);
    if (parsed.pathname.length > 1 && parsed.pathname.endsWith("/")) {
      parsed.pathname = parsed.pathname.slice(0, -1);
    }
    return parsed.toString();
  } catch {
    return url;
  }
}

/**
 * Fully normalize a URL for deduplication purposes.
 * Returns null if the URL is not a string or is empty.
 *
 * This does NOT modify the original `url` field stored in the
 * article — it produces a comparison-only value used internally.
 */
function normalizeUrl(url) {
  if (typeof url !== "string" || !url.trim()) return null;
  try {
    let normalized = url.trim();
    normalized = stripTrackingParams(normalized);
    normalized = stripFragment(normalized);
    normalized = normalizeWww(normalized);
    normalized = normalizeTrailingSlash(normalized);
    return normalized;
  } catch {
    return url.trim();
  }
}

module.exports = { normalizeUrl, stripTrackingParams, stripFragment, normalizeWww, normalizeTrailingSlash };
