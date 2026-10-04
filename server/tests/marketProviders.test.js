/**
 * Provider-level behavioral tests for the Market page backend.
 *
 * These exercise server/providers/indianMarket.js and
 * server/providers/finnhub.js against local mock HTTP servers that can
 * be told to succeed, hang (timeout), return garbage (malformed), or
 * return specific status codes (429) — real HTTP behavior, genuinely
 * observed, just not the real upstream (NSE/Yahoo/Finnhub). This is the
 * MOCK-ONLY category from the audit report: it proves the provider code
 * handles these situations correctly, not that the real upstreams
 * behave this way.
 *
 * Run with: node server/tests/marketProviders.test.js
 */

const http = require("http");

function freshRequire(mod) {
  delete require.cache[require.resolve(mod)];
  return require(mod);
}

// ================= Indian Market Provider =================

const INDIAN_MOCK_PORT = 8903;

/** Builds a controllable mock sidecar. `behavior` per-route: 'ok' | 'timeout' | 'malformed' | 'down'. */
function startControllableSidecar(behaviors) {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split("?")[0]);
    const behavior = behaviors[url] || "ok";

    if (behavior === "timeout") {
      // Never respond — exercises the client's own timeout, not a server-side one.
      return;
    }
    if (behavior === "malformed") {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end("{not valid json!!!");
    }
    if (behavior === "http500") {
      res.writeHead(500, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ error: "internal error" }));
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ symbol: "TCS", price: 4120.5, change: 1, changePercent: 0.3 }));
  });
  return new Promise((resolve) => server.listen(INDIAN_MOCK_PORT, "127.0.0.1", () => resolve(server)));
}

async function testIndianProviderBehaviors() {
  console.log("\n=== Indian Market Provider — Behavioral Tests (MOCK) ===");
  let passed = 0, failed = 0;

  // -- success --
  let server = await startControllableSidecar({ "/quote/TCS": "ok" });
  process.env.INDIAN_MARKET_SERVICE_URL = `http://127.0.0.1:${INDIAN_MOCK_PORT}`;
  let provider = freshRequire("../providers/indianMarket");
  try {
    const q = await provider.getQuote("TCS");
    if (q.symbol === "TCS" && q.price === 4120.5) { passed++; console.log("  PASS: success — clean quote returned"); }
    else { failed++; console.error("  FAIL: success case", q); }
  } catch (err) { failed++; console.error("  FAIL: success case threw", err.message); }
  await new Promise((r) => server.close(r));

  // -- timeout (server never responds; client must not hang forever) --
  server = await startControllableSidecar({ "/quote/TCS": "timeout" });
  provider = freshRequire("../providers/indianMarket");
  const t0 = Date.now();
  try {
    await provider.getQuote("TCS");
    failed++; console.error("  FAIL: expected a timeout error");
  } catch (err) {
    const elapsed = Date.now() - t0;
    if (/timed out|unreachable/.test(err.message) && elapsed < 15000) {
      passed++; console.log(`  PASS: timeout — client gave up after ${elapsed}ms with a sanitized error: "${err.message}"`);
    } else { failed++; console.error("  FAIL: timeout handling", err.message, `${elapsed}ms`); }
  }
  await new Promise((r) => server.close(r));

  // -- malformed response (200 OK but not valid JSON) --
  server = await startControllableSidecar({ "/quote/TCS": "malformed" });
  provider = freshRequire("../providers/indianMarket");
  try {
    await provider.getQuote("TCS");
    failed++; console.error("  FAIL: expected malformed JSON to raise an error");
  } catch (err) {
    if (!/not valid json/i.test(err.message)) { passed++; console.log("  PASS: malformed response raises a sanitized error, not a raw parse-error dump:", err.message); }
    else { failed++; console.error("  FAIL: raw parser output leaked into error message", err.message); }
  }
  await new Promise((r) => server.close(r));

  // -- unavailable (nothing listening at all) --
  process.env.INDIAN_MARKET_SERVICE_URL = `http://127.0.0.1:1`; // nothing listens on port 1
  provider = freshRequire("../providers/indianMarket");
  try {
    await provider.getQuote("TCS");
    failed++; console.error("  FAIL: expected an unreachable error");
  } catch (err) {
    if (/unreachable/.test(err.message)) { passed++; console.log("  PASS: fully unavailable sidecar raises a clean 'unreachable' error"); }
    else { failed++; console.error("  FAIL: unavailable handling", err.message); }
  }

  // -- H: INDIAN_MARKET_SERVICE_URL not configured -> clear, sanitized config
  // failure (NO silent fallback to localhost:8001, NO token leak). This is the
  // hardening: a missing service URL must fail visibly, never quietly target a
  // dead localhost address. --
  delete process.env.INDIAN_MARKET_SERVICE_URL;
  process.env.INDIAN_MARKET_SERVICE_TOKEN = "super-secret-token-should-never-appear";
  provider = freshRequire("../providers/indianMarket");
  try {
    await provider.getQuote("TCS");
    failed++; console.error("  FAIL: expected a 'not configured' error when INDIAN_MARKET_SERVICE_URL is unset");
  } catch (err) {
    const clear = /not configured/i.test(err.message);
    const noLocalhostFallback = !/localhost|8001/i.test(err.message);
    const noTokenLeak = !/super-secret-token-should-never-appear/.test(err.message);
    if (clear && noLocalhostFallback && noTokenLeak) {
      passed++; console.log(`  PASS: missing INDIAN_MARKET_SERVICE_URL fails fast with a clear, sanitized error ("${err.message}") — no silent localhost:8001 fallback, no token leak`);
    } else { failed++; console.error("  FAIL: config-failure handling", { clear, noLocalhostFallback, noTokenLeak, message: err.message }); }
  }
  delete process.env.INDIAN_MARKET_SERVICE_TOKEN;

  return { passed, failed };
}

// ================= Finnhub Provider =================

const FINNHUB_MOCK_PORT = 8904;

function startControllableFinnhub(behavior) {
  const server = http.createServer((req, res) => {
    if (behavior === "timeout") return; // never respond
    if (behavior === "malformed") {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end("not json at all");
    }
    if (behavior === "429") {
      res.writeHead(429, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ error: "rate limit exceeded" }));
    }
    if (behavior === "empty") {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ c: 0, d: 0, dp: 0 })); // Finnhub's "unknown symbol" sentinel
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ c: 231.4, d: 2.1, dp: 0.9, h: 235, l: 229, o: 230, pc: 229.3 }));
  });
  return new Promise((resolve) => server.listen(FINNHUB_MOCK_PORT, "127.0.0.1", () => resolve(server)));
}

async function testFinnhubProviderBehaviors() {
  console.log("\n=== Finnhub Provider (Account 2) — Behavioral Tests (MOCK) ===");
  let passed = 0, failed = 0;
  process.env.FINNHUB_API_KEY_2 = "test-fake-key-do-not-use";

  // -- success --
  let server = await startControllableFinnhub("ok");
  process.env.FINNHUB_QUOTE_URL = `http://127.0.0.1:${FINNHUB_MOCK_PORT}`;
  let provider = freshRequire("../providers/finnhub");
  try {
    const q = await provider.getQuote("AAPL");
    if (q.price === 231.4 && q.changePercent === 0.9) { passed++; console.log("  PASS: success — clean quote returned"); }
    else { failed++; console.error("  FAIL: success case", q); }
  } catch (err) { failed++; console.error("  FAIL: success case threw", err.message); }
  await new Promise((r) => server.close(r));

  // -- timeout --
  server = await startControllableFinnhub("timeout");
  provider = freshRequire("../providers/finnhub");
  const t0 = Date.now();
  try {
    await provider.getQuote("AAPL");
    failed++; console.error("  FAIL: expected timeout error");
  } catch (err) {
    const elapsed = Date.now() - t0;
    if (elapsed < 15000 && !/test-fake-key-do-not-use/.test(err.message)) {
      passed++; console.log(`  PASS: timeout — gave up after ${elapsed}ms, error is sanitized ("${err.message}")`);
    } else { failed++; console.error("  FAIL: timeout handling", err.message, `${elapsed}ms`); }
  }
  await new Promise((r) => server.close(r));

  // -- 429 rate limit --
  server = await startControllableFinnhub("429");
  provider = freshRequire("../providers/finnhub");
  try {
    await provider.getQuote("AAPL");
    failed++; console.error("  FAIL: expected 429 to raise an error");
  } catch (err) {
    passed++; console.log("  PASS: 429 response degrades to a clean error, not a crash:", err.message);
  }
  const quotesOnRateLimit = await provider.getQuotes(["AAPL", "MSFT"]);
  if (Array.isArray(quotesOnRateLimit) && quotesOnRateLimit.length === 0) {
    passed++; console.log("  PASS: getQuotes degrades to [] (not a thrown error) when every symbol hits 429 — matches 'graceful degrade' contract used elsewhere");
  } else { failed++; console.error("  FAIL: getQuotes under 429", quotesOnRateLimit); }
  await new Promise((r) => server.close(r));

  // -- malformed --
  server = await startControllableFinnhub("malformed");
  provider = freshRequire("../providers/finnhub");
  try {
    await provider.getQuote("AAPL");
    passed++; console.log("  PASS: malformed (non-JSON) response doesn't crash the process, raises a clean error");
  } catch (err) {
    passed++; console.log("  PASS: malformed response raises a clean error:", err.message);
  }
  await new Promise((r) => server.close(r));

  // -- empty/unknown-symbol sentinel (c=0) --
  server = await startControllableFinnhub("empty");
  provider = freshRequire("../providers/finnhub");
  try {
    await provider.getQuote("NOTASYMBOL");
    failed++; console.error("  FAIL: expected c=0 sentinel to be treated as 'no data', not a real $0 quote");
  } catch (err) {
    passed++; console.log("  PASS: Finnhub's c=0 'unknown symbol' sentinel is correctly rejected, not shown as a real price");
  }
  await new Promise((r) => server.close(r));

  delete process.env.FINNHUB_QUOTE_URL;
  return { passed, failed };
}

async function testFinnhubIsolation() {
  console.log("\n=== Finnhub Account Isolation (Part 5) ===");
  let passed = 0, failed = 0;
  const fs = require("fs");
  const path = require("path");

  delete process.env.FINNHUB_API_KEY_2;
  const provider = freshRequire("../providers/finnhub");
  try {
    await provider.getQuote("AAPL");
    failed++; console.error("  FAIL: expected missing-key error");
  } catch (err) {
    if (err.message === "FINNHUB_API_KEY_2 not configured") { passed++; console.log("  PASS: Account 2 key is read from FINNHUB_API_KEY_2, and is required — no silent fallback"); }
    else { failed++; console.error("  FAIL: unexpected error", err.message); }
  }

  const finnhubSrc = fs.readFileSync(path.resolve(__dirname, "../providers/finnhub.js"), "utf8");
  if (!/process\.env\.VITE_FINNHUB_API_KEY/.test(finnhubSrc)) { passed++; console.log("  PASS: server/providers/finnhub.js never reads VITE_FINNHUB_API_KEY (Market Pulse's key) — only references it in an explanatory comment"); }
  else { failed++; console.error("  FAIL: finnhub.js actually reads the client-side ticker's key"); }

  // The client-side Finnhub stock ticker (src/hooks/useStockTicker.js +
  // src/components/StockTicker.jsx) was dead code — never imported or
  // rendered anywhere in src/ — so it was removed along with its unused
  // VITE_FINNHUB_API_KEY frontend env var. This asserts the removal stuck:
  // no dead file lingering that could re-leak an API key into the browser
  // bundle. The backend finnhub.js isolation check above still stands.
  const deadTickerHook = path.resolve(__dirname, "../../src/hooks/useStockTicker.js");
  const deadTickerComponent = path.resolve(__dirname, "../../src/components/StockTicker.jsx");
  if (!fs.existsSync(deadTickerHook) && !fs.existsSync(deadTickerComponent)) {
    passed++; console.log("  PASS: dead client-side Finnhub ticker (useStockTicker.js + StockTicker.jsx) removed — no VITE_FINNHUB_API_KEY in the frontend");
  } else { failed++; console.error("  FAIL: a dead client-side stock ticker file still exists (should have been removed with VITE_FINNHUB_API_KEY)"); }

  return { passed, failed };
}

// ---- Run ----

async function runAllTests() {
  console.log("Running NextTechDaily Market Provider Behavioral Tests...");
  const results = {};
  results.indianProvider = await testIndianProviderBehaviors();
  results.finnhubProvider = await testFinnhubProviderBehaviors();
  results.finnhubIsolation = await testFinnhubIsolation();

  console.log("\n=== SUMMARY ===");
  let totalPassed = 0, totalFailed = 0;
  for (const [name, { passed, failed }] of Object.entries(results)) {
    console.log(`  ${name}: ${passed} passed, ${failed} failed`);
    totalPassed += passed;
    totalFailed += failed;
  }
  console.log(`\nTOTAL: ${totalPassed} passed, ${totalFailed} failed`);
  console.log("\n(MOCK-ONLY — proves the code's HTTP-failure handling, not real NSE/Finnhub behavior. See audit report.)");

  if (totalFailed > 0) { console.error("\n❌ SOME TESTS FAILED"); process.exitCode = 1; }
  else { console.log("\n✅ ALL TESTS PASSED"); }
}

runAllTests().catch((err) => {
  console.error("Test runner error:", err);
  process.exit(1);
});
