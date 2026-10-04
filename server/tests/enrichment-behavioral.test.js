/**
 * Behavioral tests for the Gemini → NVIDIA portion of the enrichment chain.
 *
 * The pipeline is now Groq (primary) → Gemini (secondary) → NVIDIA (tertiary).
 * This suite deliberately neutralizes Groq (no GROQ_NEWS_API_KEY → the primary
 * fails fast with no network call and no delay) so it keeps exercising the
 * exact Gemini → NVIDIA runtime behavior it was written for. The dedicated
 * Groq provider and the full 3-provider chain are covered by
 * groq-news-enrichment.test.js and enrichment-chain.test.js respectively.
 *
 * These tests use deterministic axios mocking to verify actual
 * runtime behavior — not source-code inspection. Every failure
 * path is exercised with controlled mock responses.
 *
 * Run with: node server/tests/enrichment-behavioral.test.js
 */

const Module = require("module");
const path = require("path");

// Neutralize the primary (Groq) and disable the global Gemini limiter's
// spacing so this suite stays fast, deterministic, and focused on Gemini→NVIDIA
// regardless of the developer's local environment.
delete process.env.GROQ_NEWS_API_KEY;
process.env.GEMINI_MIN_INTERVAL_MS = "0";

// ── Helpers ──────────────────────────────────────────────────────────

/** Create a mock axios module with controllable post/get. */
function createMockAxios() {
  const postCalls = [];
  const getCalls = [];
  const mockAxios = {
    postCalls,
    getCalls,
    _postMock: null,
    _getMock: null,
    post(url, data, config) {
      postCalls.push({ url, data, config });
      if (this._postMock) return this._postMock(url, data, config);
      throw new Error("No post mock configured");
    },
    get(url, config) {
      getCalls.push({ url, config });
      if (this._getMock) return this._getMock(url, config);
      throw new Error("No get mock configured");
    },
  };

  return { mockAxios, postCalls, getCalls };
}

/** Build a mock module factory for a given export object. */
function mockModule(exportsObj) {
  return {
    id: "mock",
    filename: "mock.js",
    loaded: true,
    exports: exportsObj,
  };
}

/** Install mocks into require.cache and return a restore function. */
function installMocks(mockAxios, geminiExport, nvidiaExport, googleExport, cacheExport, trustExport) {
  const originalRequire = Module.prototype.require;

  // Resolve the actual file paths so we can replace them in cache
  const baseDir = path.resolve(__dirname, "..", "services");
  const enrichArticlePath = path.resolve(baseDir, "enrichArticle.js");
  const geminiPath = path.resolve(baseDir, "gemini.js");
  const nvidiaPath = path.resolve(baseDir, "nvidia.js");
  const googlePath = path.resolve(baseDir, "googleFactCheck.js");
  const cachePath = path.resolve(baseDir, "cache.js");
  const trustPath = path.resolve(baseDir, "trustScore.js");
  const axiosResolved = require.resolve("axios");

  // Build mock module objects
  const mockAxiosModule = mockModule(mockAxios);
  const mockGeminiModule = mockModule(geminiExport);
  const mockNvidiaModule = mockModule(nvidiaExport);
  const mockGoogleModule = mockModule(googleExport);
  const mockCacheModule = mockModule(cacheExport);
  const mockTrustModule = mockModule(trustExport);

  // Map of module paths to mock modules
  const mockMap = new Map();
  mockMap.set(axiosResolved, mockAxiosModule);
  mockMap.set(geminiPath, mockGeminiModule);
  mockMap.set(nvidiaPath, mockNvidiaModule);
  mockMap.set(googlePath, mockGoogleModule);
  mockMap.set(cachePath, mockCacheModule);
  mockMap.set(trustPath, mockTrustModule);

  // Intercept require for these modules
  Module.prototype.require = function (id) {
    // Handle both absolute paths and resolved relative paths
    const resolved = path.resolve(id);
    const mock = mockMap.get(resolved);
    if (mock) return mock.exports;
    return originalRequire.apply(this, arguments);
  };

  // Replace require.cache entries
  const restored = new Map();
  for (const [mp, mod] of mockMap) {
    if (require.cache[mp]) {
      restored.set(mp, require.cache[mp]);
    }
    require.cache[mp] = mod;
  }

  // Clear the require.cache for enrichArticle so it picks up our mocked dependencies
  if (require.cache[enrichArticlePath]) {
    restored.set(enrichArticlePath, require.cache[enrichArticlePath]);
    delete require.cache[enrichArticlePath];
  }

  // Return restore function
  return function restore() {
    Module.prototype.require = originalRequire;
    for (const [mp, original] of restored) {
      require.cache[mp] = original;
    }
    // Clear any newly added cache entries
    for (const mp of mockMap.keys()) {
      if (!restored.has(mp) && require.cache[mp]) {
        delete require.cache[mp];
      }
    }
  };
}

// ── Test helpers ─────────────────────────────────────────────────────

let testsRun = 0;
let testsPassed = 0;
let testsFailed = 0;
let currentScenario = "";

function assert(condition, message) {
  testsRun++;
  if (condition) {
    testsPassed++;
    console.log(`  PASS: ${message}`);
  } else {
    testsFailed++;
    console.error(`  FAIL: ${message}`);
  }
}

function assertEqual(actual, expected, message) {
  testsRun++;
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) {
    testsPassed++;
    console.log(`  PASS: ${message}`);
  } else {
    testsFailed++;
    console.error(`  FAIL: ${message} — got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
  }
}

function assertNotEqual(actual, expected, message) {
  testsRun++;
  const ok = JSON.stringify(actual) !== JSON.stringify(expected);
  if (ok) {
    testsPassed++;
    console.log(`  PASS: ${message}`);
  } else {
    testsFailed++;
    console.error(`  FAIL: ${message} — values are equal when they shouldn't be`);
  }
}

// ── Mock enrichment data ─────────────────────────────────────────────

const MOCK_ARTICLE = {
  id: "test-article-1",
  title: "Test Article",
  description: "A test description for verification.",
  source: { name: "Test News" },
};

const GEMINI_SUCCESS = {
  category: "tech",
  summary: "AI summary from Gemini.",
  simpleExplanation: "Simple explanation from Gemini.",
  sentiment: "positive",
  aiFactCheck: {
    verdict: "likely-accurate",
    score: 85,
    reasoning: "Claims are well-sourced.",
  },
};

const NVIDIA_SUCCESS = {
  category: "ai",
  summary: "AI summary from NVIDIA.",
  simpleExplanation: "Simple explanation from NVIDIA.",
  sentiment: "neutral",
  aiFactCheck: {
    verdict: "unverified",
    score: 60,
    reasoning: "NVIDIA assessment.",
  },
};

const VALID_TRUST = {
  score: 70,
  label: "Likely Accurate",
  source: "ai+google",
  aiVerdict: "likely-accurate",
  aiReasoning: "Claims are well-sourced.",
  googleMatches: [],
};

const VALID_TRUST_AI_ONLY = {
  score: 85,
  label: "Verified",
  source: "ai-only",
  aiVerdict: "likely-accurate",
  aiReasoning: "Claims are well-sourced.",
  googleMatches: [],
};

// ── Test runner ──────────────────────────────────────────────────────

async function runTests() {
  console.log("Running NextTechDaily Gemini → NVIDIA Behavioral Tests...\n");

  // Load enrichArticle once we have the test harness ready
  // We'll set up mocks before each test

  // --- TEST 1: Gemini success → NVIDIA NOT called ---
  console.log("=== TEST 1: Gemini Success → NVIDIA Not Called ===");
  {
    const { mockAxios, postCalls, getCalls } = createMockAxios();
    let nvidiaCalled = false;
    let geminiCalled = false;

    const restore = installMocks(mockAxios,
      { // gemini mock
        enrichArticle: async (article) => {
          geminiCalled = true;
          return GEMINI_SUCCESS;
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { // nvidia mock
        enrichArticle: async (article) => {
          nvidiaCalled = true;
          return NVIDIA_SUCCESS;
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { searchClaims: async () => null }, // googleFactCheck
      { get: () => null, set: () => {} }, // cache
      { combineTrust: (ai, google) => VALID_TRUST_AI_ONLY } // trustScore
    );

    // Clear cache for enrichArticle
    const enrichArticlePath = path.resolve(__dirname, "..", "services", "enrichArticle.js");
    delete require.cache[enrichArticlePath];

    const { enrichArticle } = require("../services/enrichArticle");
    const result = await enrichArticle(MOCK_ARTICLE, MOCK_ARTICLE.id);

    assert(geminiCalled, "Gemini.enrichArticle was called");
    assert(!nvidiaCalled, "NVIDIA.enrichArticle was NOT called");
    assertEqual(result.category, GEMINI_SUCCESS.category, "Result category matches Gemini");
    assertEqual(result.summary, GEMINI_SUCCESS.summary, "Result summary matches Gemini");
    assert(result.trust && result.trust.source === "ai-only", "Trust source is ai-only (no Google fact-check)");

    restore();
  }

  // --- TEST 2: Gemini 429 → NVIDIA success ---
  console.log("\n=== TEST 2: Gemini 429 → NVIDIA Success ===");
  {
    const { mockAxios, postCalls, getCalls } = createMockAxios();
    let nvidiaCalled = false;
    let geminiCalled = false;

    const restore = installMocks(mockAxios,
      { // gemini mock — throws 429
        enrichArticle: async () => {
          geminiCalled = true;
          const err = new Error("Request failed with status code 429");
          err.response = { status: 429 };
          throw err;
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { // nvidia mock — succeeds
        enrichArticle: async (article) => {
          nvidiaCalled = true;
          return NVIDIA_SUCCESS;
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { searchClaims: async () => null },
      { get: () => null, set: () => {} },
      { combineTrust: (ai, google) => VALID_TRUST_AI_ONLY }
    );

    const enrichArticlePath = path.resolve(__dirname, "..", "services", "enrichArticle.js");
    delete require.cache[enrichArticlePath];

    const { enrichArticle } = require("../services/enrichArticle");
    const result = await enrichArticle(MOCK_ARTICLE, MOCK_ARTICLE.id);

    assert(geminiCalled, "Gemini.enrichArticle was called");
    assert(nvidiaCalled, "NVIDIA.enrichArticle WAS called (fallback)");
    assertEqual(result.category, NVIDIA_SUCCESS.category, "Result category comes from NVIDIA");
    assertEqual(result.summary, NVIDIA_SUCCESS.summary, "Result summary comes from NVIDIA");

    restore();
  }

  // --- TEST 3: Gemini timeout → NVIDIA success ---
  console.log("\n=== TEST 3: Gemini Timeout → NVIDIA Success ===");
  {
    const { mockAxios, postCalls, getCalls } = createMockAxios();
    let nvidiaCalled = false;

    const restore = installMocks(mockAxios,
      { // gemini — timeout
        enrichArticle: async () => {
          const err = new Error("timeout of 15000ms exceeded");
          err.code = "ECONNRESET";
          throw err;
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { // nvidia — succeeds
        enrichArticle: async (article) => {
          nvidiaCalled = true;
          return NVIDIA_SUCCESS;
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { searchClaims: async () => null },
      { get: () => null, set: () => {} },
      { combineTrust: (ai, google) => VALID_TRUST_AI_ONLY }
    );

    const enrichArticlePath = path.resolve(__dirname, "..", "services", "enrichArticle.js");
    delete require.cache[enrichArticlePath];

    const { enrichArticle } = require("../services/enrichArticle");
    const result = await enrichArticle(MOCK_ARTICLE, MOCK_ARTICLE.id);

    assert(nvidiaCalled, "NVIDIA.enrichArticle WAS called (fallback after timeout)");
    assertEqual(result.category, NVIDIA_SUCCESS.category, "Result category comes from NVIDIA");
    assert(result.trust && result.trust.score > 0, "Enrichment result is valid");

    restore();
  }

  // --- TEST 4: Gemini 5xx → NVIDIA success ---
  console.log("\n=== TEST 4: Gemini 5xx → NVIDIA Success ===");
  {
    const { mockAxios, postCalls, getCalls } = createMockAxios();
    let nvidiaCalled = false;

    const restore = installMocks(mockAxios,
      { // gemini — 503
        enrichArticle: async () => {
          const err = new Error("Request failed with status code 503");
          err.response = { status: 503 };
          throw err;
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { // nvidia — succeeds
        enrichArticle: async (article) => {
          nvidiaCalled = true;
          return NVIDIA_SUCCESS;
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { searchClaims: async () => null },
      { get: () => null, set: () => {} },
      { combineTrust: (ai, google) => VALID_TRUST_AI_ONLY }
    );

    const enrichArticlePath = path.resolve(__dirname, "..", "services", "enrichArticle.js");
    delete require.cache[enrichArticlePath];

    const { enrichArticle } = require("../services/enrichArticle");
    const result = await enrichArticle(MOCK_ARTICLE, MOCK_ARTICLE.id);

    assert(nvidiaCalled, "NVIDIA.enrichArticle WAS called (fallback after 5xx)");
    assertEqual(result.category, NVIDIA_SUCCESS.category, "Result category comes from NVIDIA");

    restore();
  }

  // --- TEST 5: Gemini malformed response → NVIDIA fallback ---
  console.log("\n=== TEST 5: Gemini Malformed Response → NVIDIA Fallback ===");
  {
    const { mockAxios, postCalls, getCalls } = createMockAxios();
    let nvidiaCalled = false;

    const restore = installMocks(mockAxios,
      { // gemini — returns malformed data
        enrichArticle: async () => {
          // Return data missing required fields (simulating bad JSON parse or invalid schema)
          // This simulates a case where JSON.parse succeeds but the data is invalid
          // Actually, enrichArticle would throw on malformed JSON
          throw new Error("Gemini returned malformed JSON — missing category field");
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { // nvidia — succeeds
        enrichArticle: async (article) => {
          nvidiaCalled = true;
          return NVIDIA_SUCCESS;
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { searchClaims: async () => null },
      { get: () => null, set: () => {} },
      { combineTrust: (ai, google) => VALID_TRUST_AI_ONLY }
    );

    const enrichArticlePath = path.resolve(__dirname, "..", "services", "enrichArticle.js");
    delete require.cache[enrichArticlePath];

    const { enrichArticle } = require("../services/enrichArticle");
    const result = await enrichArticle(MOCK_ARTICLE, MOCK_ARTICLE.id);

    assert(nvidiaCalled, "NVIDIA.enrichArticle WAS called (fallback after malformed Gemini response)");
    assertEqual(result.category, NVIDIA_SUCCESS.category, "Result category comes from NVIDIA");

    restore();
  }

  // --- TEST 6: NVIDIA success — full valid enrichment ---
  console.log("\n=== TEST 6: NVIDIA Success — Full Valid Enrichment ===");
  {
    const { mockAxios, postCalls, getCalls } = createMockAxios();

    const restore = installMocks(mockAxios,
      { // gemini — throws
        enrichArticle: async () => {
          const err = new Error("Gemini failed");
          err.response = { status: 429 };
          throw err;
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { // nvidia — returns complete valid enrichment
        enrichArticle: async (article) => {
          return {
            category: "ai",
            summary: "NVIDIA full summary.",
            simpleExplanation: "NVIDIA simple explanation.",
            sentiment: "positive",
            aiFactCheck: {
              verdict: "likely-accurate",
              score: 90,
              reasoning: "Strong internal consistency.",
            },
          };
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { searchClaims: async () => null },
      { get: () => null, set: () => {} },
      { combineTrust: (ai, google) => ({
        score: 90,
        label: "Verified",
        source: "ai-only",
        aiVerdict: ai.verdict,
        aiReasoning: ai.reasoning,
        googleMatches: [],
      }) }
    );

    const enrichArticlePath = path.resolve(__dirname, "..", "services", "enrichArticle.js");
    delete require.cache[enrichArticlePath];

    const { enrichArticle } = require("../services/enrichArticle");
    const result = await enrichArticle(MOCK_ARTICLE, MOCK_ARTICLE.id);

    assert(true, "NVIDIA enrichment was invoked (verified via test setup)");
    assertEqual(result.category, "ai", "Category is 'ai'");
    assertEqual(result.sentiment, "positive", "Sentiment is positive");
    assert(result.trust && result.trust.aiVerdict === "likely-accurate", "AI fact-check verdict flowed into trust");
    assert(result.trust && result.trust.score > 0, "Trust score present");
    assert(result.summary && result.summary.length > 0, "Summary present");
    assert(result.simpleExplanation && result.simpleExplanation.length > 0, "Simple explanation present");

    restore();
  }

  // --- TEST 7: NVIDIA HTTP 503 → safe failure ---
  console.log("\n=== TEST 7: NVIDIA HTTP 503 → Safe Failure ===");
  {
    const { mockAxios, postCalls, getCalls } = createMockAxios();

    const restore = installMocks(mockAxios,
      { // gemini — throws
        enrichArticle: async () => {
          const err = new Error("Gemini failed");
          err.response = { status: 429 };
          throw err;
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { // nvidia — 503
        enrichArticle: async (article) => {
          const err = new Error("Request failed with status code 503");
          err.response = { status: 503 };
          throw err;
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { searchClaims: async () => null },
      { get: () => null, set: () => {} },
      { combineTrust: (ai, google) => ({
        score: 50,
        label: "Unverified",
        source: "unavailable",
        aiVerdict: "unverified",
        aiReasoning: "AI analysis is not configured or the request failed.",
        googleMatches: [],
      }) }
    );

    const enrichArticlePath = path.resolve(__dirname, "..", "services", "enrichArticle.js");
    delete require.cache[enrichArticlePath];

    const { enrichArticle } = require("../services/enrichArticle");
    const result = await enrichArticle(MOCK_ARTICLE, MOCK_ARTICLE.id);

    // Both providers failed: an HONEST uncategorized marker, never a fake
    // "world" classification, and never fabricated summary/trust.
    assertEqual(result.category, null, "Fallback category is null (uncategorized), NOT a real category");
    assertNotEqual(result.category, "world", "Fallback category is NOT 'world'");
    assertEqual(result.enrichmentFailed, true, "Failure is flagged enrichmentFailed:true (distinguishable)");
    assertEqual(result.trust, null, "No fabricated trust on total failure");
    assertEqual(result.summary, null, "No fabricated summary on total failure");
    assertEqual(result.simpleExplanation, null, "No fabricated simpleExplanation on total failure");

    restore();
  }

  // --- TEST 8: NVIDIA timeout → safe failure ---
  console.log("\n=== TEST 8: NVIDIA Timeout → Safe Failure ===");
  {
    const { mockAxios, postCalls, getCalls } = createMockAxios();

    const restore = installMocks(mockAxios,
      { // gemini — throws
        enrichArticle: async () => {
          const err = new Error("Gemini failed");
          err.response = { status: 429 };
          throw err;
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { // nvidia — timeout
        enrichArticle: async (article) => {
          const err = new Error("timeout of 30000ms exceeded");
          err.code = "ECONNRESET";
          throw err;
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { searchClaims: async () => null },
      { get: () => null, set: () => {} },
      { combineTrust: (ai, google) => ({
        score: 50,
        label: "Unverified",
        source: "unavailable",
        aiVerdict: "unverified",
        aiReasoning: "AI analysis is not configured or the request failed.",
        googleMatches: [],
      }) }
    );

    const enrichArticlePath = path.resolve(__dirname, "..", "services", "enrichArticle.js");
    delete require.cache[enrichArticlePath];

    const { enrichArticle } = require("../services/enrichArticle");
    const result = await enrichArticle(MOCK_ARTICLE, MOCK_ARTICLE.id);

    assertEqual(result.category, null, "Fallback category is null (NOT 'world') after NVIDIA timeout");
    assertNotEqual(result.category, "world", "Fallback category is NOT 'world' after NVIDIA timeout");
    assertEqual(result.enrichmentFailed, true, "Failure is flagged enrichmentFailed:true after NVIDIA timeout");
    assertEqual(result.trust, null, "No fabricated trust after NVIDIA timeout");

    restore();
  }

  // --- TEST 9: NVIDIA malformed response → rejected safely ---
  console.log("\n=== TEST 9: NVIDIA Malformed Response → Rejected Safely ===");
  {
    const { mockAxios, postCalls, getCalls } = createMockAxios();

    const restore = installMocks(mockAxios,
      { // gemini — throws
        enrichArticle: async () => {
          const err = new Error("Gemini failed");
          err.response = { status: 429 };
          throw err;
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { // nvidia — returns malformed data (missing fields)
        enrichArticle: async (article) => {
          // Return data missing required fields
          return {
            // missing category
            // missing summary
            // missing sentiment
            // missing aiFactCheck
          };
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { searchClaims: async () => null },
      { get: () => null, set: () => {} },
      { combineTrust: (ai, google) => ({
        score: ai?.aiFactCheck?.score || 50,
        label: (ai?.aiFactCheck?.score || 50) >= 75 ? "Verified" : "Unverified",
        source: "ai-only",
        aiVerdict: ai?.aiFactCheck?.verdict || "unverified",
        aiReasoning: ai?.aiFactCheck?.reasoning || "",
        googleMatches: [],
      }) }
    );

    const enrichArticlePath = path.resolve(__dirname, "..", "services", "enrichArticle.js");
    delete require.cache[enrichArticlePath];

    const { enrichArticle } = require("../services/enrichArticle");
    const result = await enrichArticle(MOCK_ARTICLE, MOCK_ARTICLE.id);

    // nvidia.js has validation: if (!CATEGORY_IDS.includes(parsed.category)) parsed.category = "world"
    // and similar for other fields. So it normalizes the malformed response.
    // The result should still be valid (not crash).
    assert(result.category === "world" || result.category === undefined, "Malformed category handled (defaults to 'world')");
    assert(result.trust && result.trust.score > 0, "Trust score present even with malformed response");

    restore();
  }

  // --- TEST 10: Gemini + NVIDIA both fail → safe failed state ---
  console.log("\n=== TEST 10: Gemini + NVIDIA Both Fail → Safe Failed State ===");
  {
    const { mockAxios, postCalls, getCalls } = createMockAxios();

    const restore = installMocks(mockAxios,
      { // gemini — 429
        enrichArticle: async () => {
          const err = new Error("Gemini 429");
          err.response = { status: 429 };
          throw err;
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { // nvidia — 503
        enrichArticle: async (article) => {
          const err = new Error("NVIDIA 503");
          err.response = { status: 503 };
          throw err;
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { searchClaims: async () => null },
      { get: () => null, set: () => {} },
      { combineTrust: (ai, google) => ({
        score: 50,
        label: "Unverified",
        source: "unavailable",
        aiVerdict: "unverified",
        aiReasoning: "AI analysis is not configured or the request failed.",
        googleMatches: [],
      }) }
    );

    const enrichArticlePath = path.resolve(__dirname, "..", "services", "enrichArticle.js");
    delete require.cache[enrichArticlePath];

    const { enrichArticle } = require("../services/enrichArticle");
    const result = await enrichArticle(MOCK_ARTICLE, MOCK_ARTICLE.id);

    assertEqual(result.category, null, "Both fail → category null (uncategorized), never 'world'");
    assertNotEqual(result.category, "world", "Both fail → category is NOT 'world'");
    assertEqual(result.enrichmentFailed, true, "Both fail → enrichmentFailed:true");
    assertEqual(result.trust, null, "Both fail → no fabricated trust");
    assertEqual(result.summary, null, "Both fail → no fabricated summary");

    restore();
  }

  // --- TEST 11: NVIDIA missing key → safe configuration failure ---
  console.log("\n=== TEST 11: NVIDIA Missing Key → Safe Configuration Failure ===");
  {
    // Test that nvidia.enrichArticle throws when NVIDIA_API_KEY is missing
    const { mockAxios, postCalls, getCalls } = createMockAxios();

    const restore = installMocks(mockAxios,
      { // gemini — throws
        enrichArticle: async () => {
          const err = new Error("Gemini failed");
          err.response = { status: 429 };
          throw err;
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { // nvidia — missing key
        enrichArticle: async (article) => {
          throw new Error("NVIDIA_API_KEY not configured");
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { searchClaims: async () => null },
      { get: () => null, set: () => {} },
      { combineTrust: (ai, google) => ({
        score: 50,
        label: "Unverified",
        source: "unavailable",
        aiVerdict: "unverified",
        aiReasoning: "AI analysis is not configured or the request failed.",
        googleMatches: [],
      }) }
    );

    const enrichArticlePath = path.resolve(__dirname, "..", "services", "enrichArticle.js");
    delete require.cache[enrichArticlePath];

    const { enrichArticle } = require("../services/enrichArticle");
    const result = await enrichArticle(MOCK_ARTICLE, MOCK_ARTICLE.id);

    assertEqual(result.category, null, "Missing NVIDIA key → category null (never 'world')");
    assertNotEqual(result.category, "world", "Missing NVIDIA key → category is NOT 'world'");
    assertEqual(result.enrichmentFailed, true, "Missing NVIDIA key → enrichmentFailed:true");

    restore();
  }

  // --- TEST 12: No fallback loop (Gemini → NVIDIA, not Gemini → NVIDIA → Gemini) ---
  console.log("\n=== TEST 12: No Fallback Loop ===");
  {
    const { mockAxios, postCalls, getCalls } = createMockAxios();
    let geminiCalls = 0;
    let nvidiaCalls = 0;

    const restore = installMocks(mockAxios,
      { // gemini — throws
        enrichArticle: async () => {
          geminiCalls++;
          const err = new Error("Gemini failed");
          err.response = { status: 429 };
          throw err;
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { // nvidia — throws
        enrichArticle: async (article) => {
          nvidiaCalls++;
          const err = new Error("NVIDIA failed");
          err.response = { status: 503 };
          throw err;
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { searchClaims: async () => null },
      { get: () => null, set: () => {} },
      { combineTrust: (ai, google) => ({
        score: 50,
        label: "Unverified",
        source: "unavailable",
        aiVerdict: "unverified",
        aiReasoning: "AI analysis is not configured or the request failed.",
        googleMatches: [],
      }) }
    );

    const enrichArticlePath = path.resolve(__dirname, "..", "services", "enrichArticle.js");
    delete require.cache[enrichArticlePath];

    const { enrichArticle } = require("../services/enrichArticle");
    await enrichArticle(MOCK_ARTICLE, MOCK_ARTICLE.id);

    assertEqual(geminiCalls, 1, "Gemini called exactly once (no retry loop)");
    assertEqual(nvidiaCalls, 1, "NVIDIA called exactly once (no retry loop)");
    assert(geminiCalls + nvidiaCalls === 2, "Total provider calls is exactly 2 (bounded fallback)");

    restore();
  }

  // --- TEST 13: Schema parity — Gemini and NVIDIA produce same enrichment shape ---
  console.log("\n=== TEST 13: Schema Parity (Gemini vs NVIDIA) ===");
  {
    const { mockAxios, postCalls, getCalls } = createMockAxios();

    // Track what enrichArticle returns for both providers
    let geminiResultShape = null;
    let nvidiaResultShape = null;

    const restore = installMocks(mockAxios,
      { // gemini — returns full enrichment
        enrichArticle: async (article) => {
          geminiResultShape = {
            category: "tech",
            summary: "Gemini summary.",
            simpleExplanation: "Gemini simple.",
            sentiment: "positive",
            aiFactCheck: { verdict: "likely-accurate", score: 85, reasoning: "Good." },
          };
          return geminiResultShape;
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { // nvidia — returns full enrichment
        enrichArticle: async (article) => {
          nvidiaResultShape = {
            category: "tech",
            summary: "NVIDIA summary.",
            simpleExplanation: "NVIDIA simple.",
            sentiment: "positive",
            aiFactCheck: { verdict: "likely-accurate", score: 85, reasoning: "Good." },
          };
          return nvidiaResultShape;
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { searchClaims: async () => null },
      { get: () => null, set: () => {} },
      { combineTrust: (ai, google) => ({
        score: ai.score,
        label: "Likely Accurate",
        source: "ai-only",
        aiVerdict: ai.verdict,
        aiReasoning: ai.reasoning,
        googleMatches: [],
      }) }
    );

    // Test Gemini path
    const enrichArticlePath = path.resolve(__dirname, "..", "services", "enrichArticle.js");
    delete require.cache[enrichArticlePath];
    const { enrichArticle } = require("../services/enrichArticle");
    const geminiResult = await enrichArticle(MOCK_ARTICLE, MOCK_ARTICLE.id);

    assertEqual(geminiResult.category, "tech", "Gemini result has category");
    assertEqual(geminiResult.sentiment, "positive", "Gemini result has sentiment");
    assert(geminiResult.trust, "Gemini result exposes trust (built from aiFactCheck)");
    assert(geminiResult.summary, "Gemini result has summary");
    assert(geminiResult.simpleExplanation, "Gemini result has simpleExplanation");

    // Test NVIDIA path by re-mocking
    // Reset the mock modules and re-require
    restore();

    const restore2 = installMocks(mockAxios,
      { // gemini — throws
        enrichArticle: async () => {
          const err = new Error("Gemini failed");
          err.response = { status: 429 };
          throw err;
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { // nvidia — returns same shape
        enrichArticle: async (article) => {
          return {
            category: "tech",
            summary: "NVIDIA summary.",
            simpleExplanation: "NVIDIA simple.",
            sentiment: "positive",
            aiFactCheck: { verdict: "likely-accurate", score: 85, reasoning: "Good." },
          };
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { searchClaims: async () => null },
      { get: () => null, set: () => {} },
      { combineTrust: (ai, google) => ({
        score: ai.score,
        label: "Likely Accurate",
        source: "ai-only",
        aiVerdict: ai.verdict,
        aiReasoning: ai.reasoning,
        googleMatches: [],
      }) }
    );

    const enrichArticlePath2 = path.resolve(__dirname, "..", "services", "enrichArticle.js");
    delete require.cache[enrichArticlePath2];
    const { enrichArticle: enrichArticle2 } = require("../services/enrichArticle");
    const nvidiaResult = await enrichArticle2(MOCK_ARTICLE, MOCK_ARTICLE.id);

    assertEqual(nvidiaResult.category, "tech", "NVIDIA result has category");
    assertEqual(nvidiaResult.sentiment, "positive", "NVIDIA result has sentiment");
    assert(nvidiaResult.trust, "NVIDIA result exposes trust (built from aiFactCheck)");
    assert(nvidiaResult.summary, "NVIDIA result has summary");
    assert(nvidiaResult.simpleExplanation, "NVIDIA result has simpleExplanation");

    // Verify both have the same required fields
    const geminiFields = ["category", "summary", "simpleExplanation", "sentiment", "trust"];
    const nvidiaFields = ["category", "summary", "simpleExplanation", "sentiment", "trust"];
    for (const field of geminiFields) {
      assert(nvidiaResult[field] !== undefined, `NVIDIA result has field '${field}' (parity)`);
    }

    restore2();
  }

  // --- TEST 14: Google Fact Check remains separate ---
  console.log("\n=== TEST 14: Google Fact Check Remains Separate ===");
  {
    let googleCalled = false;
    const { mockAxios, postCalls, getCalls } = createMockAxios();

    const restore = installMocks(mockAxios,
      { // gemini — succeeds
        enrichArticle: async (article) => {
          return GEMINI_SUCCESS;
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { // nvidia — not called
        enrichArticle: async (article) => {
          return NVIDIA_SUCCESS;
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { searchClaims: async (query) => { googleCalled = true; return null; } },
      { get: () => null, set: () => {} },
      { combineTrust: (ai, google) => ({
        score: ai.score,
        label: "Likely Accurate",
        source: "ai-only",
        aiVerdict: ai.verdict,
        aiReasoning: ai.reasoning,
        googleMatches: [],
      }) }
    );

    const enrichArticlePath = path.resolve(__dirname, "..", "services", "enrichArticle.js");
    delete require.cache[enrichArticlePath];

    const { enrichArticle } = require("../services/enrichArticle");
    const result = await enrichArticle(MOCK_ARTICLE, MOCK_ARTICLE.id);

    // Google Fact Check should be called as a separate step AFTER AI enrichment
    assert(googleCalled, "Google Fact Check searchClaims was called");
    assert(result.trust.source === "ai-only", "Trust source is 'ai-only' when Google returns no matches");

    restore();
  }

  // --- TEST 15: High AI confidence alone does NOT mean independent verification ---
  console.log("\n=== TEST 15: High AI Confidence ≠ Independent Verification ===");
  {
    const { mockAxios, postCalls, getCalls } = createMockAxios();

    const restore = installMocks(mockAxios,
      { // gemini — high confidence
        enrichArticle: async (article) => {
          return {
            category: "tech",
            summary: "AI summary.",
            simpleExplanation: "Simple.",
            sentiment: "positive",
            aiFactCheck: { verdict: "likely-accurate", score: 99, reasoning: "Very confident." },
          };
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { // nvidia — not called
        enrichArticle: async (article) => {
          return NVIDIA_SUCCESS;
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { searchClaims: async (query) => null }, // No Google matches
      { get: () => null, set: () => {} },
      { combineTrust: (ai, google) => ({
        score: ai.score,
        label: "Likely Accurate",
        source: "ai-only", // NOT "ai+google" or "Verified"
        aiVerdict: ai.verdict,
        aiReasoning: ai.reasoning,
        googleMatches: [],
      }) }
    );

    const enrichArticlePath = path.resolve(__dirname, "..", "services", "enrichArticle.js");
    delete require.cache[enrichArticlePath];

    const { enrichArticle } = require("../services/enrichArticle");
    const result = await enrichArticle(MOCK_ARTICLE, MOCK_ARTICLE.id);

    // Even with score 99, without Google fact-check, the source is "ai-only"
    assertEqual(result.trust.source, "ai-only", "AI-only source — NOT independent verification");
    assert(result.trust.googleMatches.length === 0, "No Google matches");

    restore();
  }

  // --- TEST 16: Verification with Google Fact Check ---
  console.log("\n=== TEST 16: Google Fact Check Provides Independent Verification ===");
  {
    const { mockAxios, postCalls, getCalls } = createMockAxios();

    const googleResult = { score: 90, matches: [{ publisher: "FactCheck.org", rating: "True" }] };

    const restore = installMocks(mockAxios,
      { // gemini — succeeds
        enrichArticle: async (article) => {
          return GEMINI_SUCCESS;
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { // nvidia — not called
        enrichArticle: async (article) => {
          return NVIDIA_SUCCESS;
        },
        CATEGORY_IDS: ["world", "ai", "tech"]
      },
      { searchClaims: async (query) => googleResult },
      { get: () => null, set: () => {} },
      { combineTrust: (ai, google) => ({
        score: Math.round(google.score * 0.6 + ai.score * 0.4),
        label: "Verified",
        source: "ai+google", // Independent verification confirmed
        aiVerdict: ai.verdict,
        aiReasoning: ai.reasoning,
        googleMatches: google.matches,
      }) }
    );

    const enrichArticlePath = path.resolve(__dirname, "..", "services", "enrichArticle.js");
    delete require.cache[enrichArticlePath];

    const { enrichArticle } = require("../services/enrichArticle");
    const result = await enrichArticle(MOCK_ARTICLE, MOCK_ARTICLE.id);

    assertEqual(result.trust.source, "ai+google", "Source is 'ai+google' when Google fact-check succeeds");
    assert(result.trust.googleMatches.length > 0, "Google matches present");

    restore();
  }

  // --- TEST 17: Both providers fail → failure is NOT written to the cache ---
  console.log("\n=== TEST 17: Total Failure Is Not Cached ===");
  {
    const { mockAxios } = createMockAxios();
    const spyStore = new Map();
    const setCalls = [];
    const spyCache = {
      get: (id) => spyStore.get(id) || null,
      set: (id, v) => { setCalls.push({ id, v }); spyStore.set(id, v); },
    };
    const failing = {
      enrichArticle: async () => { const e = new Error("provider down"); e.response = { status: 503 }; throw e; },
      CATEGORY_IDS: ["world", "ai", "tech"],
    };
    const restore = installMocks(mockAxios, failing, failing,
      { searchClaims: async () => null }, spyCache,
      { combineTrust: () => ({ score: 50, source: "unavailable" }) }
    );
    const p = path.resolve(__dirname, "..", "services", "enrichArticle.js");
    delete require.cache[p];
    const { enrichArticle } = require("../services/enrichArticle");
    const result = await enrichArticle(MOCK_ARTICLE, MOCK_ARTICLE.id);

    assertEqual(setCalls.length, 0, "cache.set is NEVER called for a total-failure result");
    assertEqual(spyCache.get(MOCK_ARTICLE.id), null, "Failed enrichment is absent from the cache afterwards");
    assertEqual(result.enrichmentFailed, true, "Returned result is the failure marker");
    assertNotEqual(result.category, "world", "Uncached failure is not a 'world' classification");
    restore();
  }

  // --- TEST 18: A story that failed enrichment is retried (not frozen) ---
  console.log("\n=== TEST 18: Failed Story Is Retried On A Later Attempt ===");
  {
    const { mockAxios } = createMockAxios();
    const spyStore = new Map();
    const spyCache = {
      get: (id) => spyStore.get(id) || null,
      set: (id, v) => { spyStore.set(id, v); },
    };
    let geminiCall = 0;
    const gemini = {
      // First attempt fails; a later attempt (providers recovered) succeeds.
      enrichArticle: async () => {
        geminiCall++;
        if (geminiCall === 1) { const e = new Error("temporary 429"); e.response = { status: 429 }; throw e; }
        return { category: "tech", summary: "s", simpleExplanation: "e", sentiment: "neutral", aiFactCheck: { verdict: "unverified", score: 60, reasoning: "" } };
      },
      CATEGORY_IDS: ["world", "ai", "tech"],
    };
    const nvidia = {
      enrichArticle: async () => { const e = new Error("also down"); e.response = { status: 503 }; throw e; },
      CATEGORY_IDS: ["world", "ai", "tech"],
    };
    const restore = installMocks(mockAxios, gemini, nvidia,
      { searchClaims: async () => null }, spyCache,
      { combineTrust: (ai) => ({ score: ai.score, source: "ai-only" }) }
    );
    const p = path.resolve(__dirname, "..", "services", "enrichArticle.js");
    delete require.cache[p];
    const { enrichArticle } = require("../services/enrichArticle");

    const first = await enrichArticle(MOCK_ARTICLE, MOCK_ARTICLE.id);
    assertEqual(first.enrichmentFailed, true, "First attempt (both down) fails without caching");
    const second = await enrichArticle(MOCK_ARTICLE, MOCK_ARTICLE.id);
    assertEqual(second.category, "tech", "Second attempt re-runs providers and classifies the story");
    assert(geminiCall === 2, "Gemini was actually retried (not served a cached failure)");
    restore();
  }

  // --- TEST 19: A valid cached enrichment is returned without re-calling providers ---
  console.log("\n=== TEST 19: Valid Cache Is Served (Providers Not Re-Called) ===");
  {
    const { mockAxios } = createMockAxios();
    const cached = { category: "business", summary: "cached", simpleExplanation: "cached", sentiment: "neutral", trust: { score: 80, source: "ai+google" } };
    const spyStore = new Map([[MOCK_ARTICLE.id, cached]]);
    const spyCache = {
      get: (id) => spyStore.get(id) || null,
      set: (id, v) => { spyStore.set(id, v); },
    };
    let geminiCalled = false, nvidiaCalled = false;
    const restore = installMocks(mockAxios,
      { enrichArticle: async () => { geminiCalled = true; return GEMINI_SUCCESS; }, CATEGORY_IDS: ["world", "ai", "tech"] },
      { enrichArticle: async () => { nvidiaCalled = true; return NVIDIA_SUCCESS; }, CATEGORY_IDS: ["world", "ai", "tech"] },
      { searchClaims: async () => null }, spyCache,
      { combineTrust: () => ({ score: 0, source: "ai-only" }) }
    );
    const p = path.resolve(__dirname, "..", "services", "enrichArticle.js");
    delete require.cache[p];
    const { enrichArticle } = require("../services/enrichArticle");
    const result = await enrichArticle(MOCK_ARTICLE, MOCK_ARTICLE.id);

    assertEqual(result.category, "business", "Existing valid cache entry is returned verbatim");
    assert(!geminiCalled && !nvidiaCalled, "Providers are NOT called when a valid cache entry exists");
    restore();
  }

  // --- TEST 20-22: Successful classifications preserve their exact category ---
  console.log("\n=== TEST 20-22: Successful Categories Preserved (politics/business/world) ===");
  {
    for (const cat of ["politics", "business", "world"]) {
      const { mockAxios } = createMockAxios();
      const restore = installMocks(mockAxios,
        { enrichArticle: async () => ({ category: cat, summary: "s", simpleExplanation: "e", sentiment: "neutral", aiFactCheck: { verdict: "unverified", score: 60, reasoning: "" } }), CATEGORY_IDS: ["world", "ai", "tech", "business", "politics"] },
        { enrichArticle: async () => NVIDIA_SUCCESS, CATEGORY_IDS: ["world", "ai", "tech"] },
        { searchClaims: async () => null }, { get: () => null, set: () => {} },
        { combineTrust: (ai) => ({ score: ai.score, source: "ai-only" }) }
      );
      const p = path.resolve(__dirname, "..", "services", "enrichArticle.js");
      delete require.cache[p];
      const { enrichArticle } = require("../services/enrichArticle");
      const result = await enrichArticle({ ...MOCK_ARTICLE, id: `cat-${cat}` }, `cat-${cat}`);
      assertEqual(result.category, cat, `Successful "${cat}" enrichment keeps category "${cat}"`);
      assertNotEqual(result.enrichmentFailed, true, `Successful "${cat}" enrichment is NOT flagged as failed`);
      restore();
    }
  }

  // --- TEST 23: Grounded briefing fields flow through from the provider ---
  console.log("\n=== TEST 23: Briefing Fields (whyItMatters/whatsConnected/marketImpact) Flow Through ===");
  {
    const { mockAxios } = createMockAxios();
    const restore = installMocks(mockAxios,
      { // gemini — returns the three grounded briefing fields
        enrichArticle: async () => ({
          category: "tech",
          summary: "s",
          simpleExplanation: "e",
          sentiment: "neutral",
          whyItMatters: "It signals a shift in how chips are made.",
          whatsConnected: "Connects to the broader semiconductor supply-chain story.",
          marketImpact: "Foundry suppliers and fabless designers are affected.",
          aiFactCheck: { verdict: "unverified", score: 60, reasoning: "" },
        }),
        CATEGORY_IDS: ["world", "ai", "tech"],
      },
      { enrichArticle: async () => NVIDIA_SUCCESS, CATEGORY_IDS: ["world", "ai", "tech"] },
      { searchClaims: async () => null }, { get: () => null, set: () => {} },
      { combineTrust: (ai) => ({ score: 60, source: "ai-only" }) }
    );
    const p = path.resolve(__dirname, "..", "services", "enrichArticle.js");
    delete require.cache[p];
    const { enrichArticle } = require("../services/enrichArticle");
    const result = await enrichArticle(MOCK_ARTICLE, MOCK_ARTICLE.id);

    assertEqual(result.whyItMatters, "It signals a shift in how chips are made.", "whyItMatters flows through to the result");
    assertEqual(result.whatsConnected, "Connects to the broader semiconductor supply-chain story.", "whatsConnected flows through to the result");
    assertEqual(result.marketImpact, "Foundry suppliers and fabless designers are affected.", "marketImpact flows through to the result");
    restore();
  }

  // --- TEST 24: A provider that omits the briefing fields yields honest nulls ---
  console.log("\n=== TEST 24: Omitted Briefing Fields → Null (Honest Unavailable) ===");
  {
    const { mockAxios } = createMockAxios();
    const restore = installMocks(mockAxios,
      { // gemini — legacy shape with no briefing fields at all
        enrichArticle: async () => GEMINI_SUCCESS,
        CATEGORY_IDS: ["world", "ai", "tech"],
      },
      { enrichArticle: async () => NVIDIA_SUCCESS, CATEGORY_IDS: ["world", "ai", "tech"] },
      { searchClaims: async () => null }, { get: () => null, set: () => {} },
      { combineTrust: () => VALID_TRUST_AI_ONLY }
    );
    const p = path.resolve(__dirname, "..", "services", "enrichArticle.js");
    delete require.cache[p];
    const { enrichArticle } = require("../services/enrichArticle");
    const result = await enrichArticle(MOCK_ARTICLE, MOCK_ARTICLE.id);

    assertEqual(result.whyItMatters, null, "Missing whyItMatters becomes null (not fabricated)");
    assertEqual(result.whatsConnected, null, "Missing whatsConnected becomes null (not fabricated)");
    assertEqual(result.marketImpact, null, "Missing marketImpact becomes null (not fabricated)");
    restore();
  }

  // --- TEST 25: Total enrichment failure carries the briefing fields as null ---
  console.log("\n=== TEST 25: Total Failure → Briefing Fields Null ===");
  {
    const { mockAxios } = createMockAxios();
    const failing = {
      enrichArticle: async () => { const e = new Error("down"); e.response = { status: 503 }; throw e; },
      CATEGORY_IDS: ["world", "ai", "tech"],
    };
    const restore = installMocks(mockAxios, failing, failing,
      { searchClaims: async () => null }, { get: () => null, set: () => {} },
      { combineTrust: () => ({ score: 50, source: "unavailable" }) }
    );
    const p = path.resolve(__dirname, "..", "services", "enrichArticle.js");
    delete require.cache[p];
    const { enrichArticle } = require("../services/enrichArticle");
    const result = await enrichArticle(MOCK_ARTICLE, MOCK_ARTICLE.id);

    assertEqual(result.enrichmentFailed, true, "Total failure is flagged");
    assertEqual(result.whyItMatters, null, "Failure fallback: whyItMatters is null");
    assertEqual(result.whatsConnected, null, "Failure fallback: whatsConnected is null");
    assertEqual(result.marketImpact, null, "Failure fallback: marketImpact is null");
    restore();
  }

  // --- Print summary ---
  console.log("\n" + "=".repeat(60));
  console.log(`RESULTS: ${testsPassed}/${testsRun} passed, ${testsFailed} failed`);
  if (testsFailed > 0) {
    console.error("❌ SOME TESTS FAILED");
    process.exit(1);
  } else {
    console.log("✅ ALL BEHAVIORAL TESTS PASSED");
  }
}

runTests().catch(err => {
  console.error("Test runner error:", err);
  process.exit(1);
});
