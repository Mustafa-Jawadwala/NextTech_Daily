/**
 * Unit tests for the PRIMARY news-enrichment provider,
 * server/services/groqNewsEnrichment.js.
 *
 * axios is mocked — these tests NEVER call the live Groq API and consume no
 * quota. They verify: successful enrichment + normalized schema, missing-key
 * handling, bounded retry on 429/5xx/network (retry-after honored, never
 * infinite), fail-fast on malformed JSON / missing required fields, key
 * transport (Bearer header, never in the URL), and config isolation
 * (GROQ_NEWS_API_KEY only — never the assistant's GROQ_API_KEY).
 *
 * Run with: node server/tests/groq-news-enrichment.test.js
 */

const path = require("path");

// Zero out backoff so retry paths run instantly; bound retries at 2.
process.env.GROQ_NEWS_RETRY_BASE_MS = "0";
process.env.GROQ_NEWS_RETRY_MAX_MS = "0";
process.env.GROQ_NEWS_MAX_RETRIES = "2";
delete process.env.GROQ_NEWS_MODEL; // exercise the hard-coded default

let passed = 0, failed = 0;
function assert(cond, msg) {
  if (cond) { passed++; console.log(`  PASS: ${msg}`); }
  else { failed++; console.error(`  FAIL: ${msg}`); }
}

/** Load a FRESH copy of groqNewsEnrichment.js with axios replaced by `mockAxios`. */
function loadWithMockAxios(mockAxios) {
  const axiosResolved = require.resolve("axios");
  const modPath = path.resolve(__dirname, "..", "services", "groqNewsEnrichment.js");
  const savedAxios = require.cache[axiosResolved];

  require.cache[axiosResolved] = { id: axiosResolved, filename: axiosResolved, loaded: true, exports: mockAxios };
  delete require.cache[modPath];

  let mod;
  try {
    mod = require("../services/groqNewsEnrichment");
  } finally {
    if (savedAxios) require.cache[axiosResolved] = savedAxios;
    else delete require.cache[axiosResolved];
    delete require.cache[modPath];
  }
  return mod;
}

/** A well-formed Groq chat-completion envelope wrapping `obj` as JSON content. */
function groqResponse(obj) {
  return { data: { choices: [{ message: { content: JSON.stringify(obj) } }] } };
}

const GOOD = {
  category: "tech",
  summary: "A clear two-sentence summary. It states the facts.",
  simpleExplanation: "Explained simply for a teenager. No jargon here.",
  sentiment: "positive",
  whyItMatters: "It matters because X. The stakes are Y.",
  whatsConnected: "Connects to the broader AI chip trend.",
  marketImpact: "Could affect NVDA and the GPU market.",
  aiFactCheck: { verdict: "likely-accurate", score: 82, reasoning: "Specific and sourced." },
};

const FAKE_KEY = "gsk_FAKE_NEWS_TEST_KEY_DO_NOT_USE_000000";

async function run() {
  console.log("Running NextTechDaily Groq News Enrichment Tests...\n");

  const prevNewsKey = process.env.GROQ_NEWS_API_KEY;
  const prevAssistantKey = process.env.GROQ_API_KEY;

  // === A. Successful enrichment returns the normalized schema ===
  console.log("=== A. Success ===");
  {
    process.env.GROQ_NEWS_API_KEY = FAKE_KEY;
    let capturedUrl = null, capturedBody = null;
    const mockAxios = {
      post: async (url, body) => { capturedUrl = url; capturedBody = body; return groqResponse(GOOD); },
    };
    const groq = loadWithMockAxios(mockAxios);
    const out = await groq.enrichArticle({ title: "t", description: "d", source: "Reuters" });

    assert(out.category === "tech", "returns category");
    assert(out.summary === GOOD.summary, "returns summary");
    assert(out.simpleExplanation === GOOD.simpleExplanation, "returns simpleExplanation");
    assert(out.sentiment === "positive", "returns sentiment");
    assert(out.whyItMatters && out.whatsConnected && out.marketImpact, "returns grounded briefing fields");
    assert(out.aiFactCheck && out.aiFactCheck.verdict === "likely-accurate" && out.aiFactCheck.score === 82,
      "returns aiFactCheck { verdict, score, reasoning }");
    assert(capturedUrl === "https://api.groq.com/openai/v1/chat/completions", "posts to the Groq endpoint");
    assert(capturedBody.model === "openai/gpt-oss-120b", "uses the default GROQ_NEWS_MODEL");
    assert(capturedBody.response_format && capturedBody.response_format.type === "json_object",
      "requests a JSON object response");
  }

  // === key transport: Bearer header, never in the URL/body ===
  console.log("\n=== Key transport (no leak) ===");
  {
    process.env.GROQ_NEWS_API_KEY = FAKE_KEY;
    let capturedUrl = null, capturedBody = null, capturedConfig = null;
    const mockAxios = {
      post: async (url, body, config) => { capturedUrl = url; capturedBody = body; capturedConfig = config; return groqResponse(GOOD); },
    };
    const groq = loadWithMockAxios(mockAxios);
    await groq.enrichArticle({ title: "t", description: "d", source: "Reuters" });

    assert(capturedConfig?.headers?.Authorization === `Bearer ${FAKE_KEY}`, "key sent via Authorization: Bearer header");
    assert(!String(capturedUrl).includes(FAKE_KEY), "key does NOT appear in the URL");
    assert(!JSON.stringify(capturedBody).includes(FAKE_KEY), "key does NOT appear in the request body");
  }

  // === B. Missing GROQ_NEWS_API_KEY → throws, no network call ===
  console.log("\n=== B. Missing key ===");
  {
    delete process.env.GROQ_NEWS_API_KEY;
    process.env.GROQ_API_KEY = "gsk_ASSISTANT_KEY_SHOULD_NOT_BE_USED";
    let posted = false;
    const mockAxios = { post: async () => { posted = true; return groqResponse(GOOD); } };
    const groq = loadWithMockAxios(mockAxios);
    let thrown = null;
    try { await groq.enrichArticle({ title: "t", description: "d" }); } catch (e) { thrown = e; }

    assert(thrown && /GROQ_NEWS_API_KEY/.test(thrown.message), "throws when GROQ_NEWS_API_KEY is missing");
    assert(!posted, "makes NO network call when the key is missing");
    assert(!/gsk_ASSISTANT/.test(thrown.message), "never falls back to the assistant's GROQ_API_KEY");
    delete process.env.GROQ_API_KEY;
  }

  // === C. 429 is retried then succeeds (retry-after honored, bounded) ===
  console.log("\n=== C. 429 rate limit ===");
  {
    process.env.GROQ_NEWS_API_KEY = FAKE_KEY;
    let calls = 0;
    const mockAxios = {
      post: async () => {
        calls++;
        if (calls < 3) {
          const err = new Error("Request failed with status code 429");
          err.response = { status: 429, headers: { "retry-after": "1" }, data: { error: { code: "rate_limit_exceeded", message: "slow down" } } };
          throw err;
        }
        return groqResponse(GOOD);
      },
    };
    const groq = loadWithMockAxios(mockAxios);
    const out = await groq.enrichArticle({ title: "t", description: "d" });
    assert(out.category === "tech", "recovers after transient 429s");
    assert(calls === 3, "retried exactly up to the bound (2 retries → 3 attempts)");
  }

  // === C2. Persistent 429 → throws after the retry bound (never infinite) ===
  console.log("\n=== C2. Persistent 429 ===");
  {
    process.env.GROQ_NEWS_API_KEY = FAKE_KEY;
    let calls = 0;
    const mockAxios = {
      post: async () => {
        calls++;
        const err = new Error("Request failed with status code 429");
        err.response = { status: 429, headers: {}, data: { error: { code: "rate_limit_exceeded", message: "nope" } } };
        throw err;
      },
    };
    const groq = loadWithMockAxios(mockAxios);
    let thrown = null;
    try { await groq.enrichArticle({ title: "t", description: "d" }); } catch (e) { thrown = e; }
    assert(thrown && /429/.test(thrown.message), "throws on persistent 429 (so the chain falls to Gemini)");
    assert(calls === 3, "stops after a bounded number of attempts (no infinite retry)");
    assert(!/Bearer/.test(thrown.message) && !thrown.message.includes(FAKE_KEY), "error never leaks the key");
  }

  // === D. 5xx is retried ===
  console.log("\n=== D. 5xx server error ===");
  {
    process.env.GROQ_NEWS_API_KEY = FAKE_KEY;
    let calls = 0;
    const mockAxios = {
      post: async () => {
        calls++;
        if (calls < 2) { const err = new Error("Request failed with status code 503"); err.response = { status: 503, headers: {}, data: {} }; throw err; }
        return groqResponse(GOOD);
      },
    };
    const groq = loadWithMockAxios(mockAxios);
    const out = await groq.enrichArticle({ title: "t", description: "d" });
    assert(out.category === "tech" && calls === 2, "retries once on 5xx then succeeds");
  }

  // === E. network/timeout is retried, then surfaces its code ===
  console.log("\n=== E. Timeout / network ===");
  {
    process.env.GROQ_NEWS_API_KEY = FAKE_KEY;
    let calls = 0;
    const mockAxios = {
      post: async () => { calls++; const err = new Error("timeout of 20000ms exceeded"); err.code = "ETIMEDOUT"; throw err; },
    };
    const groq = loadWithMockAxios(mockAxios);
    let thrown = null;
    try { await groq.enrichArticle({ title: "t", description: "d" }); } catch (e) { thrown = e; }
    assert(thrown && /ETIMEDOUT/.test(thrown.message), "surfaces the network code after exhausting retries");
    assert(calls === 3, "retries network errors up to the bound");
  }

  // === F. Malformed JSON → fail FAST, no retry ===
  console.log("\n=== F. Malformed response ===");
  {
    process.env.GROQ_NEWS_API_KEY = FAKE_KEY;
    let calls = 0;
    const mockAxios = { post: async () => { calls++; return { data: { choices: [{ message: { content: "not json {{{" } }] } }; } };
    const groq = loadWithMockAxios(mockAxios);
    let thrown = null;
    try { await groq.enrichArticle({ title: "t", description: "d" }); } catch (e) { thrown = e; }
    assert(thrown && /malformed JSON/i.test(thrown.message), "throws on malformed JSON (not treated as success)");
    assert(calls === 1, "does NOT retry malformed output (fails fast to the next provider)");
  }

  // === F2. Valid JSON but missing required field → reject, no retry ===
  console.log("\n=== F2. Missing required field ===");
  {
    process.env.GROQ_NEWS_API_KEY = FAKE_KEY;
    let calls = 0;
    const mockAxios = { post: async () => { calls++; return groqResponse({ category: "tech", sentiment: "neutral" }); } };
    const groq = loadWithMockAxios(mockAxios);
    let thrown = null;
    try { await groq.enrichArticle({ title: "t", description: "d" }); } catch (e) { thrown = e; }
    assert(thrown && /missing required field/i.test(thrown.message), "rejects a response missing summary/simpleExplanation");
    assert(calls === 1, "does NOT retry a schema-invalid response");
  }

  // === G. Normalization: invalid category/sentiment → safe defaults; "null"-ish briefing → true null ===
  console.log("\n=== G. Normalization & schema compatibility ===");
  {
    process.env.GROQ_NEWS_API_KEY = FAKE_KEY;
    const mockAxios = {
      post: async () => groqResponse({
        category: "banana", // invalid → "world"
        summary: "Valid summary here. Second sentence.",
        simpleExplanation: "Simple take. Second sentence.",
        sentiment: "angry", // invalid → "neutral"
        whyItMatters: "N/A",   // → null
        whatsConnected: "   ", // → null
        marketImpact: "none",  // → null
        aiFactCheck: { verdict: "bogus", score: 999, reasoning: "" },
      }),
    };
    const groq = loadWithMockAxios(mockAxios);
    const out = await groq.enrichArticle({ title: "t", description: "d" });
    assert(out.category === "world", "invalid category normalizes to 'world'");
    assert(out.sentiment === "neutral", "invalid sentiment normalizes to 'neutral'");
    assert(out.whyItMatters === null && out.whatsConnected === null && out.marketImpact === null,
      "null-ish briefing fields become real null (no filler)");
    assert(out.aiFactCheck.verdict === "unverified", "invalid verdict normalizes to 'unverified'");
    assert(out.aiFactCheck.score === 100, "out-of-range score is clamped to 0-100");
    assert(groq.CATEGORY_IDS.length === 9, "exports the shared 9-category contract");
  }

  // Restore env
  if (prevNewsKey === undefined) delete process.env.GROQ_NEWS_API_KEY; else process.env.GROQ_NEWS_API_KEY = prevNewsKey;
  if (prevAssistantKey === undefined) delete process.env.GROQ_API_KEY; else process.env.GROQ_API_KEY = prevAssistantKey;

  console.log("\n" + "=".repeat(60));
  console.log(`RESULTS: ${passed}/${passed + failed} passed, ${failed} failed`);
  if (failed > 0) { console.error("❌ SOME TESTS FAILED"); process.exit(1); }
  console.log("✅ ALL GROQ NEWS ENRICHMENT TESTS PASSED");
}

run().catch((err) => { console.error("Test runner error:", err); process.exit(1); });
