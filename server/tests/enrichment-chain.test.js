/**
 * Behavioral tests for the FULL enrichment orchestration in
 * server/services/enrichArticle.js: the Groq → Gemini → NVIDIA → honest-failure
 * chain.
 *
 * Every provider is mocked (no live Groq/Gemini/NVIDIA/Google calls, no quota
 * consumed). These assert actual runtime behavior: provider ordering, that a
 * success short-circuits later providers, each provider is called at most once
 * (no loop), the honest uncached failure marker, cache short-circuit, and the
 * preserved result schema.
 *
 * Run with: node server/tests/enrichment-chain.test.js
 */

const path = require("path");

let passed = 0, failed = 0;
function assert(cond, msg) {
  if (cond) { passed++; console.log(`  PASS: ${msg}`); }
  else { failed++; console.error(`  FAIL: ${msg}`); }
}

const baseDir = path.resolve(__dirname, "..", "services");
const P = (name) => path.resolve(baseDir, name);

/**
 * Load a fresh enrichArticle.js with every dependency replaced by the given
 * mock export objects. geminiLimiter is mocked as a transparent pass-through
 * so Gemini behavior is driven purely by its own mock.
 */
function loadEnrichWith({ groqNews, gemini, nvidia, google, cache, trust }) {
  const mocks = new Map([
    [P("groqNewsEnrichment.js"), groqNews],
    [P("gemini.js"), gemini],
    [P("nvidia.js"), nvidia],
    [P("geminiLimiter.js"), { schedule: (task) => Promise.resolve().then(task) }],
    [P("googleFactCheck.js"), google],
    [P("cache.js"), cache],
    [P("trustScore.js"), trust],
  ]);
  const enrichPath = P("enrichArticle.js");

  const saved = new Map();
  for (const [mp, exp] of mocks) {
    saved.set(mp, require.cache[mp]);
    require.cache[mp] = { id: mp, filename: mp, loaded: true, exports: exp };
  }
  saved.set(enrichPath, require.cache[enrichPath]);
  delete require.cache[enrichPath];

  let mod;
  try {
    mod = require("../services/enrichArticle");
  } finally {
    for (const [mp, orig] of saved) {
      if (orig) require.cache[mp] = orig; else delete require.cache[mp];
    }
  }
  return mod;
}

/** A spy enrichment provider: records calls and returns `result` or throws `err`. */
function provider({ result, err, tag }) {
  const spy = { calls: 0 };
  spy.enrichArticle = async () => {
    spy.calls++;
    if (err) throw err;
    return { ...result, _by: tag };
  };
  return spy;
}

function enrichResult(category) {
  return {
    category,
    summary: "sum",
    simpleExplanation: "simple",
    sentiment: "neutral",
    whyItMatters: "why",
    whatsConnected: null,
    marketImpact: null,
    aiFactCheck: { verdict: "unverified", score: 50, reasoning: "r" },
  };
}

function freshCache() {
  const store = new Map();
  return { store, get: (k) => store.get(k), set: (k, v) => store.set(k, v) };
}
const trustMock = { combineTrust: (ai, g) => ({ score: ai ? ai.score : null, source: "ai-only", google: g }) };
const googleOk = { searchClaims: async () => ({ matches: [] }) };

const ARTICLE = { title: "Headline", description: "Body", source: { name: "Reuters" } };

async function run() {
  console.log("Running NextTechDaily Enrichment Chain (Groq→Gemini→NVIDIA) Tests...\n");

  // === Primary: Groq succeeds → Gemini & NVIDIA NOT called ===
  console.log("=== Groq (primary) success ===");
  {
    const groqNews = provider({ result: enrichResult("ai"), tag: "groq" });
    const gemini = provider({ result: enrichResult("tech"), tag: "gemini" });
    const nvidia = provider({ result: enrichResult("world"), tag: "nvidia" });
    const cache = freshCache();
    const { enrichArticle } = loadEnrichWith({ groqNews, gemini, nvidia, google: googleOk, cache, trust: trustMock });
    const out = await enrichArticle(ARTICLE, "id-1");

    assert(groqNews.calls === 1, "Groq is called");
    assert(gemini.calls === 0, "Gemini is NOT called when Groq succeeds");
    assert(nvidia.calls === 0, "NVIDIA is NOT called when Groq succeeds");
    assert(out.category === "ai", "result comes from Groq");
    assert(out.summary === "sum" && out.sentiment === "neutral" && "trust" in out, "result keeps the enrichment schema");
    assert(cache.store.has("id-1"), "successful enrichment is cached");
    assert(out.enrichmentFailed === undefined, "success is not flagged as failed");
  }

  // === H. Groq fails → Gemini (secondary) succeeds → NVIDIA NOT called ===
  console.log("\n=== H. Groq → Gemini fallback ===");
  {
    const groqNews = provider({ err: new Error("Groq (news) enrichment failed: HTTP 429"), tag: "groq" });
    const gemini = provider({ result: enrichResult("tech"), tag: "gemini" });
    const nvidia = provider({ result: enrichResult("world"), tag: "nvidia" });
    const cache = freshCache();
    const { enrichArticle } = loadEnrichWith({ groqNews, gemini, nvidia, google: googleOk, cache, trust: trustMock });
    const out = await enrichArticle(ARTICLE, "id-2");

    assert(groqNews.calls === 1 && gemini.calls === 1, "Groq then Gemini are each called once");
    assert(nvidia.calls === 0, "NVIDIA is NOT called when Gemini succeeds");
    assert(out.category === "tech", "result comes from Gemini");
    assert(cache.store.has("id-2"), "Gemini-sourced success is cached");
  }

  // === I. Groq + Gemini fail → NVIDIA (tertiary) succeeds ===
  console.log("\n=== I. Groq → Gemini → NVIDIA fallback ===");
  {
    const groqNews = provider({ err: new Error("Groq down"), tag: "groq" });
    const gemini = provider({ err: new Error("Gemini 403"), tag: "gemini" });
    const nvidia = provider({ result: enrichResult("world"), tag: "nvidia" });
    const cache = freshCache();
    const { enrichArticle } = loadEnrichWith({ groqNews, gemini, nvidia, google: googleOk, cache, trust: trustMock });
    const out = await enrichArticle(ARTICLE, "id-3");

    assert(groqNews.calls === 1 && gemini.calls === 1 && nvidia.calls === 1, "all three providers tried exactly once each");
    assert(out.category === "world" && out.enrichmentFailed === undefined, "result comes from NVIDIA");
    assert(cache.store.has("id-3"), "NVIDIA-sourced success is cached");
  }

  // === J. All three fail → honest, UNCACHED failure marker ===
  console.log("\n=== J. All providers fail → honest failure ===");
  {
    const groqNews = provider({ err: new Error("Groq down"), tag: "groq" });
    const gemini = provider({ err: new Error("Gemini down"), tag: "gemini" });
    const nvidia = provider({ err: new Error("NVIDIA down"), tag: "nvidia" });
    const cache = freshCache();
    const { enrichArticle } = loadEnrichWith({ groqNews, gemini, nvidia, google: googleOk, cache, trust: trustMock });
    const out = await enrichArticle(ARTICLE, "id-4");

    assert(groqNews.calls === 1 && gemini.calls === 1 && nvidia.calls === 1, "each provider tried exactly once (no loop)");
    assert(out.category === null && out.enrichmentFailed === true, "returns an uncategorized honest-failure marker (never 'world')");
    assert(out.summary === null && out.sentiment === null && out.trust === null, "no fabricated summary/sentiment/trust");
    assert(!cache.store.has("id-4"), "failure is NOT cached (story stays retriable)");
  }

  // === Cache short-circuit: a cached result skips ALL providers ===
  console.log("\n=== Cache short-circuit ===");
  {
    const groqNews = provider({ result: enrichResult("ai"), tag: "groq" });
    const gemini = provider({ result: enrichResult("tech"), tag: "gemini" });
    const nvidia = provider({ result: enrichResult("world"), tag: "nvidia" });
    const cache = freshCache();
    cache.store.set("id-5", { category: "business", cached: true });
    const { enrichArticle } = loadEnrichWith({ groqNews, gemini, nvidia, google: googleOk, cache, trust: trustMock });
    const out = await enrichArticle(ARTICLE, "id-5");

    assert(out.category === "business" && out.cached === true, "cached result is returned verbatim");
    assert(groqNews.calls === 0 && gemini.calls === 0 && nvidia.calls === 0, "no provider is called on a cache hit");
  }

  // === Google Fact Check failure does not break AI enrichment ===
  console.log("\n=== Google Fact Check isolation ===");
  {
    const groqNews = provider({ result: enrichResult("ai"), tag: "groq" });
    const gemini = provider({ result: enrichResult("tech"), tag: "gemini" });
    const nvidia = provider({ result: enrichResult("world"), tag: "nvidia" });
    const cache = freshCache();
    const googleBroken = { searchClaims: async () => { throw new Error("factcheck 500"); } };
    const { enrichArticle } = loadEnrichWith({ groqNews, gemini, nvidia, google: googleBroken, cache, trust: trustMock });
    const out = await enrichArticle(ARTICLE, "id-6");

    assert(out.category === "ai" && !out.enrichmentFailed, "enrichment still succeeds when Google Fact Check fails");
    assert(cache.store.has("id-6"), "result is cached despite the fact-check step failing");
  }

  console.log("\n" + "=".repeat(60));
  console.log(`RESULTS: ${passed}/${passed + failed} passed, ${failed} failed`);
  if (failed > 0) { console.error("❌ SOME TESTS FAILED"); process.exit(1); }
  console.log("✅ ALL ENRICHMENT CHAIN TESTS PASSED");
}

run().catch((err) => { console.error("Test runner error:", err); process.exit(1); });
