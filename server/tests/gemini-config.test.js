/**
 * Regression tests for the two Gemini bugs found during the enrichment
 * investigation (Oct 2026):
 *
 *   1. The default model must stay a real, generateContent-capable model id
 *      ("gemini-3.5-flash-lite", verified HTTP 200) so a config drift back to
 *      an unpublished id can't silently 404 every call once the key is valid.
 *   2. gemini.js re-threw axios's opaque "Request failed with status code N",
 *      hiding the real reason (the configured key is blocked from the
 *      Generative Language API: HTTP 403 PERMISSION_DENIED). That opacity is
 *      why the failure went undiagnosed.
 *
 * These tests exercise the real gemini.js (axios is mocked — no live calls)
 * and assert on actual runtime behavior, not source-code inspection.
 *
 * Run with: node server/tests/gemini-config.test.js
 */

const Module = require("module");
const path = require("path");

let passed = 0, failed = 0;
function assert(cond, msg) {
  if (cond) { passed++; console.log(`  PASS: ${msg}`); }
  else { failed++; console.error(`  FAIL: ${msg}`); }
}

/** Load a FRESH copy of gemini.js with axios replaced by `mockAxios`. */
function loadGeminiWithMockAxios(mockAxios) {
  const axiosResolved = require.resolve("axios");
  const geminiPath = path.resolve(__dirname, "..", "services", "gemini.js");
  const originalRequire = Module.prototype.require;
  const savedAxios = require.cache[axiosResolved];

  require.cache[axiosResolved] = { id: axiosResolved, filename: axiosResolved, loaded: true, exports: mockAxios };
  delete require.cache[geminiPath];

  let gemini;
  try {
    gemini = require("../services/gemini");
  } finally {
    Module.prototype.require = originalRequire;
    if (savedAxios) require.cache[axiosResolved] = savedAxios;
    else delete require.cache[axiosResolved];
    delete require.cache[geminiPath];
  }
  return gemini;
}

async function run() {
  console.log("Running NextTechDaily Gemini Config/Error Regression Tests...\n");

  const FAKE_KEY = "AIza_FAKE_TEST_KEY_DO_NOT_USE_000000000";
  const prevKey = process.env.GEMINI_API_KEY;
  const prevModel = process.env.GEMINI_MODEL;
  process.env.GEMINI_API_KEY = FAKE_KEY;
  delete process.env.GEMINI_MODEL; // exercise the hard-coded default

  // === 1. Default model is valid (regression for gemini-3.5-flash-lite) ===
  console.log("=== Default model configuration ===");
  {
    let capturedUrl = null;
    const mockAxios = {
      post: async (url) => {
        capturedUrl = url;
        return { data: { candidates: [{ content: { parts: [{ text: JSON.stringify({
          category: "tech", summary: "s", simpleExplanation: "e", sentiment: "neutral",
          aiFactCheck: { verdict: "unverified", score: 60, reasoning: "" },
        }) }] } }] } };
      },
    };
    const gemini = loadGeminiWithMockAxios(mockAxios);
    await gemini.enrichArticle({ title: "t", description: "d", source: "Reuters" });

    assert(capturedUrl.includes("gemini-3.5-flash-lite"),
      "Default model is the current intended 'gemini-3.5-flash-lite'");
    assert(capturedUrl.includes(":generateContent"),
      "Endpoint targets the generateContent method");
  }

  // === 2. API key is sent as a header, never in the URL (no leak) ===
  console.log("\n=== API key transport (no URL leak) ===");
  {
    let capturedUrl = null, capturedConfig = null;
    const mockAxios = {
      post: async (url, _body, config) => {
        capturedUrl = url; capturedConfig = config;
        return { data: { candidates: [{ content: { parts: [{ text: JSON.stringify({
          category: "tech", summary: "s", simpleExplanation: "e", sentiment: "neutral",
          aiFactCheck: { verdict: "unverified", score: 60, reasoning: "" },
        }) }] } }] } };
      },
    };
    const gemini = loadGeminiWithMockAxios(mockAxios);
    await gemini.enrichArticle({ title: "t", description: "d", source: "Reuters" });

    assert(!capturedUrl.includes(FAKE_KEY), "API key does NOT appear in the request URL");
    assert(capturedConfig?.headers?.["x-goog-api-key"] === FAKE_KEY,
      "API key is sent via the x-goog-api-key header");
  }

  // === 3. A structured API error is surfaced (not swallowed) and never leaks the key ===
  console.log("\n=== Error surfacing (regression for opaque 403) ===");
  {
    const mockAxios = {
      post: async () => {
        const err = new Error("Request failed with status code 403");
        err.response = {
          status: 403,
          data: { error: { status: "PERMISSION_DENIED", message: "Requests to this API ... GenerateContent are blocked." } },
        };
        err.config = { url: `https://generativelanguage.googleapis.com/v1beta/models/x:generateContent` };
        throw err;
      },
    };
    const gemini = loadGeminiWithMockAxios(mockAxios);
    let thrown = null;
    try {
      await gemini.enrichArticle({ title: "t", description: "d", source: "Reuters" });
    } catch (e) { thrown = e; }

    assert(thrown, "gemini.enrichArticle throws on API error (so NVIDIA fallback still triggers)");
    assert(/403/.test(thrown.message), "Error message includes the HTTP status (403)");
    assert(/PERMISSION_DENIED/.test(thrown.message), "Error message includes Google's error status");
    assert(/blocked/i.test(thrown.message), "Error message includes Google's human-readable reason");
    assert(!thrown.message.includes(FAKE_KEY), "Error message does NOT leak the API key");
  }

  // === 4. A network/timeout error surfaces its code (not an opaque message) ===
  console.log("\n=== Network/timeout error surfacing ===");
  {
    const mockAxios = {
      post: async () => {
        const err = new Error("timeout of 15000ms exceeded");
        err.code = "ETIMEDOUT";
        throw err;
      },
    };
    const gemini = loadGeminiWithMockAxios(mockAxios);
    let thrown = null;
    try {
      await gemini.enrichArticle({ title: "t", description: "d", source: "Reuters" });
    } catch (e) { thrown = e; }

    assert(thrown && /ETIMEDOUT/.test(thrown.message),
      "Timeout error surfaces its network code (ETIMEDOUT)");
  }

  // Restore env
  if (prevKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = prevKey;
  if (prevModel === undefined) delete process.env.GEMINI_MODEL; else process.env.GEMINI_MODEL = prevModel;

  console.log("\n" + "=".repeat(60));
  console.log(`RESULTS: ${passed}/${passed + failed} passed, ${failed} failed`);
  if (failed > 0) { console.error("❌ SOME TESTS FAILED"); process.exit(1); }
  console.log("✅ ALL GEMINI CONFIG TESTS PASSED");
}

run().catch((err) => { console.error("Test runner error:", err); process.exit(1); });
