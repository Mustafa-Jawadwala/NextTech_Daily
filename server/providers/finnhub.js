const axios = require("axios");

/**
 * Server-only Finnhub client — Account 2, used exclusively by the new
 * Market page backend (server/services/market.js). Completely separate
 * from the existing client-side Market Pulse ticker (VITE_FINNHUB_API_KEY,
 * src/hooks/useStockTicker.js), which is untouched by this file and
 * keeps using its own key/account.
 *
 * FINNHUB_API_KEY_2 lives only in server/.env (never committed, never
 * sent to the frontend) — same convention as GEMINI_API_KEY and
 * NEWSDATA_API_KEY in providers/newsData.js and services/gemini.js.
 *
 * Every exported function throws a short, sanitized Error on failure.
 * The request URL always contains the API key as a query param
 * (Finnhub's own auth scheme — see the existing useStockTicker.js for
 * the same pattern client-side), so error messages here deliberately
 * never include the request URL or axios's raw error object, only a
 * symbol name and a generic reason.
 */

const QUOTE_URL = process.env.FINNHUB_QUOTE_URL || "https://finnhub.io/api/v1/quote";
// FINNHUB_QUOTE_URL is a test-only override (not documented in
// server/.env.example, not needed in production) so
// server/tests/marketProviders.test.js can point this at a local mock
// HTTP server and genuinely exercise timeout/429/malformed-response
// handling — behavior otherwise unverifiable without a live Finnhub key
// and real network access. Unset, it's exactly the real endpoint.
const TIMEOUT_MS = 8000;

function getApiKey() {
  const apiKey = process.env.FINNHUB_API_KEY_2;
  if (!apiKey) throw new Error("FINNHUB_API_KEY_2 not configured");
  return apiKey;
}

/**
 * Live quote for one symbol via Finnhub's /quote endpoint (same
 * endpoint the existing client-side ticker uses — see
 * src/hooks/useStockTicker.js — but called server-side here, with the
 * second, backend-only key).
 */
async function getQuote(symbol) {
  const apiKey = getApiKey();
  try {
    const res = await axios.get(QUOTE_URL, {
      params: { symbol: symbol.toUpperCase(), token: apiKey },
      timeout: TIMEOUT_MS,
    });
    const data = res.data;
    // Finnhub returns c=current price, d=change, dp=percent change,
    // h/l/o/pc=day high/low/open/previous close (unused by the ticker,
    // used here for Overview/Tech Watch context).
    if (typeof data.c !== "number" || data.c === 0) {
      throw new Error("empty quote");
    }
    return {
      symbol: symbol.toUpperCase(),
      price: data.c,
      change: data.d,
      changePercent: data.dp,
      dayHigh: data.h,
      dayLow: data.l,
      open: data.o,
      previousClose: data.pc,
    };
  } catch (err) {
    // Deliberately no err/err.message from axios here — it can echo the
    // request URL, which includes the API key as a query param.
    throw new Error(`Finnhub: quote unavailable for ${symbol.toUpperCase()}`);
  }
}

/**
 * Quotes for several symbols in parallel. Per-symbol failures don't
 * fail the whole batch — a failed symbol is simply omitted, same
 * "degrade gracefully" convention the existing ticker uses per-symbol.
 */
async function getQuotes(symbols) {
  const results = await Promise.all(
    symbols.map(async (symbol) => {
      try {
        return await getQuote(symbol);
      } catch (err) {
        console.warn(`[NextTech Daily] ${err.message}`);
        return null;
      }
    })
  );
  return results.filter(Boolean);
}

module.exports = { getQuote, getQuotes };
