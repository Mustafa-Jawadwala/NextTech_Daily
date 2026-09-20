const axios = require("axios");

/**
 * Node-side client for the Indian Market Service (indian-market-service/,
 * a separate Python/FastAPI process — see its README). This file talks
 * HTTP only; it contains no NSE/curl_cffi/session logic of its own —
 * that all lives in the Python sidecar. This mirrors the same
 * "one file owns the external system's shape, everything downstream
 * uses a normalized shape" convention as providers/newsData.js.
 *
 * Every exported function throws a short, sanitized Error on failure
 * (network error, timeout, or a non-2xx from the sidecar) — never the
 * raw axios error object, which could carry the sidecar's internal URL
 * or a Python-side error string. server/services/market.js decides how
 * to degrade (e.g. omit a section) per the project's existing
 * provider-throws/caller-degrades convention (see providers/newsData.js,
 * services/gemini.js). Nothing here is ever sent straight to the
 * frontend unmodified.
 */

const BASE_URL = process.env.INDIAN_MARKET_SERVICE_URL || "http://localhost:8001";
const TIMEOUT_MS = 8000;

const client = axios.create({ baseURL: BASE_URL, timeout: TIMEOUT_MS });

/**
 * Wraps one call to the sidecar. Normalizes every failure mode (network
 * error, timeout, non-2xx response) into one short Error message that
 * names the operation but never leaks the sidecar's raw response body,
 * URL, or a Python traceback.
 */
async function request(label, config) {
  try {
    const res = await client.request(config);
    // axios's default JSON transform does NOT throw on invalid JSON —
    // it silently falls back to returning the raw response text. A
    // malformed sidecar response must not be allowed to flow upstream
    // as if it were real data (e.g. a raw string reaching market.js,
    // which expects an object with named fields).
    if (typeof res.data !== "object" || res.data === null) {
      throw new Error("malformed response (not valid JSON)");
    }
    return res.data;
  } catch (err) {
    if (err.message === "malformed response (not valid JSON)") {
      throw new Error(`Indian market service: ${label} returned a malformed response`);
    }
    if (err.response) {
      // Sidecar responded with an error shape ({"error": "..."}) — safe
      // to surface just that short message, not the full response.
      const detail = err.response.data?.error || `HTTP ${err.response.status}`;
      throw new Error(`Indian market service: ${label} failed (${detail})`);
    }
    if (err.code === "ECONNABORTED") {
      throw new Error(`Indian market service: ${label} timed out`);
    }
    throw new Error(`Indian market service: ${label} unreachable`);
  }
}

/** Live quote for one NSE symbol, e.g. getQuote("TCS"). */
async function getQuote(symbol) {
  return request(`quote(${symbol})`, { url: `/quote/${encodeURIComponent(symbol)}` });
}

/** Live data for one index, e.g. getIndex("NIFTY 50"). */
async function getIndex(name) {
  return request(`index(${name})`, { url: `/index/${encodeURIComponent(name)}` });
}

/** Every NSE index with current value/change. */
async function getAllIndices() {
  return request("indices", { url: "/indices" });
}

/** Today's top gaining stocks. */
async function getGainers() {
  return request("gainers", { url: "/gainers" });
}

/** Today's top losing stocks. */
async function getLosers() {
  return request("losers", { url: "/losers" });
}

/** Sectoral indices ranked by % change. */
async function getSectors() {
  return request("sectors", { url: "/sectors" });
}

/** Market open/closed status for all segments. */
async function getMarketStatus() {
  return request("status", { url: "/status" });
}

/**
 * Historical OHLC data. `type` is "equity" (default) or "index".
 * Dates (fromDate/toDate) are DD-MM-YYYY, matching the sidecar/NSE format.
 */
async function getHistory(symbol, { fromDate = "", toDate = "", type = "equity" } = {}) {
  return request(`history(${symbol})`, {
    url: `/history/${encodeURIComponent(symbol)}`,
    params: { from_date: fromDate, to_date: toDate, type },
  });
}

module.exports = {
  getQuote,
  getIndex,
  getAllIndices,
  getGainers,
  getLosers,
  getSectors,
  getMarketStatus,
  getHistory,
};
