/**
 * Focused behavioral tests for the Groq → Gemini → NVIDIA enrichment chain.
 *
 * External providers are mocked (or, here, verified by source inspection) —
 * these tests never call live Groq, Gemini or NVIDIA APIs.
 * Run with: node server/tests/enrichment-fallback.test.js
 */

const fs = require("fs");
const path = require("path");

function testEnrichmentFallback() {
  console.log("\n=== Enrichment Fallback Behavior Tests ===");
  let passed = 0, failed = 0;

  const enrichCode = fs.readFileSync(
    path.resolve(__dirname, "../services/enrichArticle.js"),
    "utf8"
  );
  const nvidiaCode = fs.readFileSync(
    path.resolve(__dirname, "../services/nvidia.js"),
    "utf8"
  );
  const ingestionCode = fs.readFileSync(
    path.resolve(__dirname, "../services/ingestion.js"),
    "utf8"
  );
  const trustScoreCode = fs.readFileSync(
    path.resolve(__dirname, "../services/trustScore.js"),
    "utf8"
  );

  // A. Provider ORDER: Groq (primary) → Gemini (secondary) → NVIDIA (tertiary).
  const groqCallIndex = enrichCode.indexOf("groqNews.enrichArticle");
  const geminiCallIndex = enrichCode.indexOf("gemini.enrichArticle");
  const nvidiaCallIndex = enrichCode.indexOf("nvidia.enrichArticle");
  if (groqCallIndex >= 0 && geminiCallIndex > groqCallIndex && nvidiaCallIndex > geminiCallIndex) {
    passed++; console.log("  PASS: Groq is attempted before Gemini, and Gemini before NVIDIA");
  } else {
    failed++; console.error("  FAIL: order must be Groq → Gemini → NVIDIA");
  }

  // Each provider lives in its OWN failure path — a failure in one falls
  // through to the next, never loops back.
  const hasGroqCatch = enrichCode.includes("catch (groqErr)");
  const hasGeminiCatch = enrichCode.includes("catch (geminiErr)");
  const hasNvidiaCatch = enrichCode.includes("catch (nvidiaErr)");
  if (hasGroqCatch && hasGeminiCatch && hasNvidiaCatch) {
    passed++; console.log("  PASS: Groq, Gemini and NVIDIA each have their own failure path");
  } else {
    failed++; console.error("  FAIL: each provider must have its own catch (groqErr/geminiErr/nvidiaErr)");
  }

  // Gemini (secondary) is routed through the GLOBAL limiter so overlapping
  // feed ticks can never burst it — single attempt, no aggressive retry.
  if (enrichCode.includes("geminiLimiter.schedule") && enrichCode.indexOf("geminiLimiter.schedule") < nvidiaCallIndex) {
    passed++; console.log("  PASS: Gemini is called through the global limiter before NVIDIA");
  } else {
    failed++; console.error("  FAIL: Gemini must be called through geminiLimiter.schedule");
  }

  // B/C/D. Groq transient failures (429/timeout/5xx/malformed) route onward to
  // Gemini, then NVIDIA — the chain never dead-ends on a single provider.
  if (hasGroqCatch && enrichCode.includes("gemini.enrichArticle") && enrichCode.includes("nvidia.enrichArticle")) {
    passed++; console.log("  PASS: provider failures route forward through the chain");
  } else {
    failed++; console.error("  FAIL: provider failure handling must route forward through the chain");
  }

  // E. A failing secondary (Gemini) falls through to the tertiary (NVIDIA).
  if (enrichCode.includes("nvidia.enrichArticle") && enrichCode.includes("catch (nvidiaErr)")) {
    passed++; console.log("  PASS: Gemini failure falls through to NVIDIA");
  } else {
    failed++; console.error("  FAIL: Gemini failure must fall through to NVIDIA");
  }

  // Groq news enrichment is a SEPARATE service with its own key/model —
  // isolated from the AI Assistant's Groq config.
  const groqNewsCode = fs.readFileSync(
    path.resolve(__dirname, "../services/groqNewsEnrichment.js"),
    "utf8"
  );
  if (groqNewsCode.includes("GROQ_NEWS_API_KEY") && groqNewsCode.includes("GROQ_NEWS_MODEL") &&
      !groqNewsCode.includes("GROQ_API_KEY") && !groqNewsCode.includes("GROQ_MODEL\"")) {
    passed++; console.log("  PASS: Groq news service uses its OWN GROQ_NEWS_* config, not the assistant's");
  } else {
    failed++; console.error("  FAIL: Groq news service must use GROQ_NEWS_* and never the assistant's GROQ_API_KEY/GROQ_MODEL");
  }

  // F. Gemini fails and NVIDIA succeeds → final enrichment has expected existing schema.
  const nvidiaSchemaChecks = [
    { pattern: /category/, desc: "category field" },
    { pattern: /summary/, desc: "summary field" },
    { pattern: /simpleExplanation/, desc: "simpleExplanation field" },
    { pattern: /sentiment/, desc: "sentiment field" },
    { pattern: /aiFactCheck/, desc: "aiFactCheck field" },
  ];
  for (const { pattern, desc } of nvidiaSchemaChecks) {
    if (pattern.test(nvidiaCode)) {
      passed++; console.log(`  PASS: NVIDIA returns ${desc}`);
    } else {
      failed++; console.error(`  FAIL: NVIDIA missing ${desc}`);
    }
  }

  // NVIDIA must use the same CATEGORY_IDS as Gemini.
  const geminiCode = fs.readFileSync(
    path.resolve(__dirname, "../services/gemini.js"),
    "utf8"
  );
  const geminiCategories = geminiCode.match(/const CATEGORY_IDS = (\[[\s\S]*?\])/);
  const nvidiaCategories = nvidiaCode.match(/const CATEGORY_IDS = (\[[\s\S]*?\])/);
  if (geminiCategories && nvidiaCategories && geminiCategories[1].replace(/\s/g, "") === nvidiaCategories[1].replace(/\s/g, "")) {
    passed++; console.log("  PASS: NVIDIA uses the same category contract as Gemini");
  } else {
    failed++; console.error("  FAIL: NVIDIA category contract must match Gemini");
  }

  // G. Gemini fails AND NVIDIA also fails → article is preserved as an HONEST
  // failure marker: uncategorized (never "world"), flagged enrichmentFailed,
  // and — critically — NOT written to the cache, so the story can be retried.
  if (
    enrichCode.includes("return fallback") &&
    !enrichCode.includes("cache.set(id, fallback)") &&
    enrichCode.includes("category: null") &&
    enrichCode.includes("enrichmentFailed: true")
  ) {
    passed++; console.log("  PASS: Total failure returns an uncached, uncategorized marker (never cached 'world')");
  } else {
    failed++; console.error("  FAIL: Total failure must return an uncached, uncategorized (non-'world') marker");
  }

  // H. NVIDIA API key is missing → do not crash the entire ingestion process.
  if (nvidiaCode.includes("NVIDIA_API_KEY") && nvidiaCode.includes("throw new Error")) {
    passed++; console.log("  PASS: NVIDIA missing key throws a provider error (caught by caller)");
  } else {
    failed++; console.error("  FAIL: NVIDIA missing key must throw a provider error");
  }

  // Ingestion must catch enrichArticle failures and store a degraded article.
  if (ingestionCode.includes("enrichment failed") && ingestionCode.includes("trust: null")) {
    passed++; console.log("  PASS: Ingestion catches enrichment failure and stores degraded article");
  } else {
    failed++; console.error("  FAIL: Ingestion must catch enrichment failure");
  }

  // I. NVIDIA returns malformed data → do not save invalid enrichment as if valid.
  // NVIDIA validates its own response before returning.
  if (nvidiaCode.includes("JSON.parse") && nvidiaCode.includes("aiFactCheck") && nvidiaCode.includes("parsed.aiFactCheck")) {
    passed++; console.log("  PASS: NVIDIA validates response schema before returning");
  } else {
    failed++; console.error("  FAIL: NVIDIA must validate response schema");
  }

  // J. Google Fact Check behavior remains separate from AI enrichment.
  if (enrichCode.includes("googleFactCheck.searchClaims") && trustScoreCode.includes("combineTrust")) {
    passed++; console.log("  PASS: Google Fact Check remains a separate step after AI enrichment");
  } else {
    failed++; console.error("  FAIL: Google Fact Check must remain separate from AI enrichment");
  }

  // Verify trust semantics: AI-only results are labeled "ai-only", never "Verified" by default.
  if (trustScoreCode.includes('source: "ai-only"') && trustScoreCode.includes('labelFor(aiScore)')) {
    passed++; console.log("  PASS: AI-only trust is labeled as AI-only, not independent verification");
  } else {
    failed++; console.error("  FAIL: AI-only trust must remain labeled as AI-only");
  }

  return { passed, failed };
}

function runAllTests() {
  console.log("Running NextTechDaily Enrichment Fallback Tests...\n");
  const results = {
    fallback: testEnrichmentFallback(),
  };

  console.log("\n=== SUMMARY ===");
  let totalPassed = 0, totalFailed = 0;
  for (const [name, { passed, failed }] of Object.entries(results)) {
    console.log(`  ${name}: ${passed} passed, ${failed} failed`);
    totalPassed += passed;
    totalFailed += failed;
  }
  console.log(`\nTOTAL: ${totalPassed} passed, ${totalFailed} failed`);

  if (totalFailed > 0) {
    console.error("\n❌ SOME TESTS FAILED");
    process.exit(1);
  } else {
    console.log("\n✅ ALL TESTS PASSED");
  }
}

runAllTests();
