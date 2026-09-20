const express = require("express");
const market = require("../services/market");

/**
 * GET /api/market — the Market page's single read endpoint.
 *
 * The whole per-section failure model lives in services/market.js: every
 * section is independently cached, degrades to stale-or-empty on its own,
 * and is wrapped in a {status, provider, updatedAt, message, data}
 * envelope. So getMarketData() is expected to RESOLVE even when individual
 * upstreams (the Indian sidecar, Finnhub, MongoDB) are down — a failed
 * section shows up as status:"not_updated", never as a failed request.
 *
 * The try/catch here is only for the unexpected case where the whole
 * orchestrator throws (a programming error, not a provider outage). It
 * degrades to a sanitized 503 — never an axios error object, a stack
 * trace, or anything carrying the sidecar URL / API key, matching the
 * same "provider throws, caller sanitizes" convention used by
 * /api/news and /api/assistant in server.js.
 */
const router = express.Router();

router.get("/", async (req, res) => {
  try {
    const data = await market.getMarketData();
    res.json(data);
  } catch (err) {
    console.error("[Market API] Error:", err.message);
    res.status(503).json({ message: "Market data is temporarily unavailable. Please try again later." });
  }
});

module.exports = router;
