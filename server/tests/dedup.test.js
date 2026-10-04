/**
 * Focused deterministic tests for NextTechDaily deduplication logic.
 * No external dependencies (no MongoDB, no external APIs).
 * Run with: node server/tests/dedup.test.js
 */

const { normalizeUrl } = require("../db/urlNormalizer");
const { titleSimilarity } = require("../db/articleRepository");
const { deduplicateArticles } = require("../services/deduplicate");

// ---- URL Normalization Tests ----
function testUrlNormalization() {
  console.log("\n=== URL Normalization Tests ===");
  let passed = 0, failed = 0;

  const cases = [
    // [input, expected]
    ["https://example.com/article?utm_source=rss", "https://example.com/article"],
    ["https://www.example.com/article", "https://example.com/article"],
    ["https://example.com/article/", "https://example.com/article"],
    ["https://example.com/article#section", "https://example.com/article"],
    ["https://example.com/article?fbclid=123&utm_medium=social", "https://example.com/article"],
    ["https://www.example.com/article?utm_campaign=test&gclid=abc#fragment", "https://example.com/article"],
    ["http://example.com/path?utm_source=a&utm_medium=b&utm_campaign=c", "http://example.com/path"],
    ["https://example.com/", "https://example.com/"],
    ["", null],
    [null, null],
    ["not-a-url", "not-a-url"], // fallback returns original on parse error
  ];

  for (const [input, expected] of cases) {
    const result = normalizeUrl(input);
    const ok = result === expected;
    if (ok) {
      passed++;
      console.log(`  PASS: normalizeUrl("${input}") => "${result}"`);
    } else {
      failed++;
      console.error(`  FAIL: normalizeUrl("${input}") => "${result}" (expected "${expected}")`);
    }
  }
  return { passed, failed };
}

// ---- Title Similarity Tests ----
function testTitleSimilarity() {
  console.log("\n=== Title Similarity Tests ===");
  let passed = 0, failed = 0;

  const cases = [
    // [titleA, titleB, expectedMinSimilarity, description]
    ["Breaking: Major Tech Deal Announced", "Breaking: Major Tech Deal Announced", 1.0, "identical titles"],
    ["Apple Announces New iPhone", "Apple announces new iphone", 1.0, "case insensitive"],
    ["Tech Giant Buys Startup", "Tech Giant Acquires Startup", 0.5, "synonyms differ"],
    ["Stock Market Rises Today", "Stock Market Falls Today", 0.5, "opposite verbs"],
    ["AI Revolution Changes Everything", "AI Revolution Changes Everything Now", 0.8, "subset"],
    ["Short", "Short", 1.0, "short identical"],
    ["A B C", "A B C D", 0.75, "subset words"],
    ["", "anything", 0, "empty vs non-empty"],
    ["   ", "   ", 0, "whitespace only"],
  ];

  for (const [a, b, minSim, desc] of cases) {
    const sim = titleSimilarity(a, b);
    const ok = sim >= minSim - 0.01; // small epsilon
    if (ok) {
      passed++;
      console.log(`  PASS: similarity("${a}", "${b}") = ${sim.toFixed(3)} (${desc})`);
    } else {
      failed++;
      console.error(`  FAIL: similarity("${a}", "${b}") = ${sim.toFixed(3)} expected >= ${minSim} (${desc})`);
    }
  }
  return { passed, failed };
}

// ---- API-level Deduplication Tests ----
function testApiDedup() {
  console.log("\n=== API-Level Deduplication Tests ===");
  let passed = 0, failed = 0;

  const now = new Date().toISOString();
  const earlier = new Date(Date.now() - 3600000).toISOString(); // 1 hour earlier
  const muchEarlier = new Date(Date.now() - 7200000).toISOString(); // 2 hours earlier

  // Test 1: Exact ID dedup - keep most recent
  const articles1 = [
    { id: "a1", title: "Story A", publishedAt: now, url: "https://a.com/1", normalizedUrl: "https://a.com/1" },
    { id: "a1", title: "Story A (dup)", publishedAt: earlier, url: "https://a.com/1?utm=1", normalizedUrl: "https://a.com/1" },
  ];
  const r1 = deduplicateArticles(articles1);
  if (r1.length === 1 && r1[0].publishedAt === now) {
    passed++; console.log("  PASS: exact ID dedup keeps most recent");
  } else { failed++; console.error("  FAIL: exact ID dedup", r1); }

  // Test 2: Normalized URL dedup - keep most recent
  const articles2 = [
    { id: "b1", title: "Story B", publishedAt: now, url: "https://b.com/1", normalizedUrl: "https://b.com/1" },
    { id: "b2", title: "Story B (diff id)", publishedAt: earlier, url: "https://b.com/1?fbclid=xyz", normalizedUrl: "https://b.com/1" },
  ];
  const r2 = deduplicateArticles(articles2);
  if (r2.length === 1 && r2[0].publishedAt === now) {
    passed++; console.log("  PASS: normalized URL dedup keeps most recent");
  } else { failed++; console.error("  FAIL: normalized URL dedup", r2); }

  // Test 3: Different articles pass through
  const articles3 = [
    { id: "c1", title: "Story C1", publishedAt: now, url: "https://c.com/1", normalizedUrl: "https://c.com/1" },
    { id: "c2", title: "Story C2", publishedAt: earlier, url: "https://c.com/2", normalizedUrl: "https://c.com/2" },
  ];
  const r3 = deduplicateArticles(articles3);
  if (r3.length === 2) {
    passed++; console.log("  PASS: different articles both kept");
  } else { failed++; console.error("  FAIL: different articles", r3); }

  // Test 4: Title similarity fallback - same source, near-identical titles
  const articles4 = [
    { id: "d1", title: "Apple Announces New iPhone 15 Features Today", source: { name: "TechNews" }, publishedAt: now, url: "https://d.com/1", normalizedUrl: "https://d.com/1" },
    { id: "d2", title: "Apple Announces New iPhone 15 Features Today!", source: { name: "TechNews" }, publishedAt: earlier, url: "https://d.com/2", normalizedUrl: "https://d.com/2" },
    { id: "d3", title: "Completely Different Story Here", source: { name: "TechNews" }, publishedAt: muchEarlier, url: "https://d.com/3", normalizedUrl: "https://d.com/3" },
  ];
  const r4 = deduplicateArticles(articles4);
  // d1 and d2 have identical normalized titles (punctuation removed)
  // so titleSimilarity should be 1.0 >= 0.95 threshold -> deduped, keep d1 (newer)
  // d3 is different enough, keep it
  if (r4.length === 2 && r4.some(a => a.id === "d1") && r4.some(a => a.id === "d3")) {
    passed++; console.log("  PASS: title similarity fallback works");
  } else { failed++; console.error("  FAIL: title similarity", JSON.stringify(r4.map(a => ({id: a.id, title: a.title})))); }

  // Test 5: Different sources - no title similarity dedup even if titles similar
  const articles5 = [
    { id: "e1", title: "Apple Announces iPhone", source: { name: "TechNews" }, publishedAt: now, url: "https://e.com/1", normalizedUrl: "https://e.com/1" },
    { id: "e2", title: "Apple Announces iPhone", source: { name: "GadgetWorld" }, publishedAt: earlier, url: "https://e.com/2", normalizedUrl: "https://e.com/2" },
  ];
  const r5 = deduplicateArticles(articles5);
  if (r5.length === 2) {
    passed++; console.log("  PASS: different sources not deduped by title");
  } else { failed++; console.error("  FAIL: different sources", r5); }

  // Test 6: Null/empty URLs handled
  const articles6 = [
    { id: "f1", title: "No URL Story", publishedAt: now, url: null, normalizedUrl: null },
    { id: "f2", title: "Another No URL", publishedAt: earlier, url: "", normalizedUrl: null },
  ];
  const r6 = deduplicateArticles(articles6);
  if (r6.length === 2) {
    passed++; console.log("  PASS: null/empty URLs handled");
  } else { failed++; console.error("  FAIL: null/empty URLs", r6); }

  // Test 7: Regression - returned array sorted newest-first by publishedAt
  const articles7 = [
    { id: "g1", title: "Old Story", publishedAt: earlier, url: "https://g.com/1", normalizedUrl: "https://g.com/1" },
    { id: "g2", title: "Recent Story", publishedAt: now, url: "https://g.com/2", normalizedUrl: "https://g.com/2" },
    { id: "g3", title: "Middle Story", publishedAt: muchEarlier, url: "https://g.com/3", normalizedUrl: "https://g.com/3" },
  ];
  const r7 = deduplicateArticles(articles7);
  // Array should be sorted newest-first (g2 before g1 before g3 since g2 has most recent publishedAt)
  if (r7.length === 3 && r7[0].publishedAt === now && r7[1].publishedAt === earlier && r7[2].publishedAt === muchEarlier) {
    passed++; console.log("  PASS: returned array sorted newest-first by publishedAt");
  } else { failed++; console.error("  FAIL: returned array not sorted newest-first", r7); }

  return { passed, failed };
}

// ---- Scheduler Configuration Tests ----
function testSchedulerConfig() {
  console.log("\n=== Scheduler Configuration Tests ===");
  let passed = 0, failed = 0;

  const { DEFAULT_FEEDS } = require("../services/ingestion");

  const expectedFeeds = [
    { name: "general-india", intervalMinutes: 20 },
    { name: "india-nation", intervalMinutes: 20 },
    { name: "india-regional", intervalMinutes: 30 },
    { name: "india-institutions", intervalMinutes: 30 },
    { name: "technology-worldwide", intervalMinutes: 30 },
    { name: "ai-worldwide", intervalMinutes: 30 },
    { name: "education-india", intervalMinutes: 60 },
  ];

  if (DEFAULT_FEEDS.length === 7) {
    passed++; console.log("  PASS: 7 feeds configured");
  } else { failed++; console.error("  FAIL: expected 7 feeds, got", DEFAULT_FEEDS.length); }

  for (const expected of expectedFeeds) {
    const feed = DEFAULT_FEEDS.find(f => f.name === expected.name);
    if (feed && feed.intervalMinutes === expected.intervalMinutes) {
      passed++; console.log(`  PASS: feed "${expected.name}" interval = ${feed.intervalMinutes} min`);
    } else { failed++; console.error(`  FAIL: feed "${expected.name}" not found or wrong interval`, feed); }
  }

  // Verify params are set correctly
  const genIndia = DEFAULT_FEEDS.find(f => f.name === "general-india");
  if (genIndia && genIndia.params.country === "in" && genIndia.params.language === "en") {
    passed++; console.log("  PASS: general-india params correct");
  } else { failed++; console.error("  FAIL: general-india params", genIndia); }

  // India CORE (nation headlines) — top-headlines endpoint, category=nation
  const indiaNation = DEFAULT_FEEDS.find(f => f.name === "india-nation");
  if (indiaNation && indiaNation.params.endpoint === "top-headlines" && indiaNation.params.country === "in" && indiaNation.params.category === "nation") {
    passed++; console.log("  PASS: india-nation params correct");
  } else { failed++; console.error("  FAIL: india-nation params", indiaNation); }

  // India REGIONAL DISCOVERY — search endpoint, newest-first, with a rotation
  const indiaRegional = DEFAULT_FEEDS.find(f => f.name === "india-regional");
  if (indiaRegional && indiaRegional.params.endpoint === "search" && indiaRegional.params.country === "in" &&
      indiaRegional.params.sortby === "publishedAt" && Array.isArray(indiaRegional.queryRotation) && indiaRegional.queryRotation.length > 0) {
    passed++; console.log(`  PASS: india-regional params + rotation (${indiaRegional.queryRotation.length} regions)`);
  } else { failed++; console.error("  FAIL: india-regional params", indiaRegional); }

  // India PUBLIC INSTITUTIONS — search endpoint, newest-first, with a rotation
  const indiaInstitutions = DEFAULT_FEEDS.find(f => f.name === "india-institutions");
  if (indiaInstitutions && indiaInstitutions.params.endpoint === "search" && indiaInstitutions.params.country === "in" &&
      indiaInstitutions.params.sortby === "publishedAt" && Array.isArray(indiaInstitutions.queryRotation) &&
      indiaInstitutions.queryRotation.includes("Election Commission of India")) {
    passed++; console.log(`  PASS: india-institutions params + rotation (${indiaInstitutions.queryRotation.length} topics)`);
  } else { failed++; console.error("  FAIL: india-institutions params", indiaInstitutions); }

  const techWorld = DEFAULT_FEEDS.find(f => f.name === "technology-worldwide");
  if (techWorld && techWorld.params.category === "technology" && techWorld.params.language === "en") {
    passed++; console.log("  PASS: technology-worldwide params correct");
  } else { failed++; console.error("  FAIL: technology-worldwide params", techWorld); }

  const aiWorld = DEFAULT_FEEDS.find(f => f.name === "ai-worldwide");
  if (aiWorld && aiWorld.params.category === "technology" && aiWorld.params.keyword === "artificial intelligence" && aiWorld.params.language === "en") {
    passed++; console.log("  PASS: ai-worldwide params correct");
  } else { failed++; console.error("  FAIL: ai-worldwide params", aiWorld); }

  const eduIndia = DEFAULT_FEEDS.find(f => f.name === "education-india");
  if (eduIndia && eduIndia.params.country === "in" && eduIndia.params.category === "science" && eduIndia.params.keyword === "education" && eduIndia.params.language === "en") {
    passed++; console.log("  PASS: education-india params correct");
  } else { failed++; console.error("  FAIL: education-india params", eduIndia); }

  // Quota arithmetic: scheduled requests/day must stay comfortably below the
  // hard GNews limit of 500 (target ~350-380, headroom >= 120).
  const perDay = DEFAULT_FEEDS.reduce((sum, f) => sum + (1440 / f.intervalMinutes), 0);
  if (perDay <= 380 && (500 - perDay) >= 120) {
    passed++; console.log(`  PASS: scheduled total = ${perDay}/day, headroom = ${500 - perDay} (>=120)`);
  } else { failed++; console.error(`  FAIL: scheduled total = ${perDay}/day, headroom = ${500 - perDay}`); }

  return { passed, failed };
}

// ---- GNews Daily Budget Guard Tests ----
async function testGnewsBudget() {
  console.log("\n=== GNews Daily Budget Guard Tests ===");
  let passed = 0, failed = 0;

  const budget = require("../services/gnewsBudget");

  // Default budget is 500 (the account's hard limit) when the env var is unset.
  delete process.env.GNEWS_DAILY_REQUEST_BUDGET;
  await budget._reset();
  if (budget.configuredBudget() === 500) {
    passed++; console.log("  PASS: default budget is 500");
  } else { failed++; console.error("  FAIL: default budget", budget.configuredBudget()); }

  // A small configured budget is honored, and consumption stops exactly at it.
  process.env.GNEWS_DAILY_REQUEST_BUDGET = "3";
  await budget._reset();
  const r1 = await budget.tryConsume();
  const r2 = await budget.tryConsume();
  const r3 = await budget.tryConsume();
  const r4 = await budget.tryConsume();
  if (r1.allowed && r2.allowed && r3.allowed && !r4.allowed && r4.used === 3 && r4.budget === 3) {
    passed++; console.log("  PASS: consumption stops exactly at the configured budget (3 allowed, 4th denied)");
  } else { failed++; console.error("  FAIL: budget enforcement", { r1, r2, r3, r4 }); }

  // A denied attempt must NOT increment the counter (no fake requests counted).
  const before = (await budget.snapshot()).used;
  await budget.tryConsume(); // denied
  const after = (await budget.snapshot()).used;
  if (before === 3 && after === 3) {
    passed++; console.log("  PASS: denied attempts do not inflate the counter");
  } else { failed++; console.error("  FAIL: denied attempt changed counter", { before, after }); }

  // Reset the env so it can't leak into other tests / the running process.
  delete process.env.GNEWS_DAILY_REQUEST_BUDGET;
  await budget._reset();

  return { passed, failed };
}

// ---- Enrichment Fallback Tests ----
function testEnrichmentFallback() {
  console.log("\n=== Enrichment Fallback Tests ===");
  let passed = 0, failed = 0;

  // Test the fallback object structure by checking enrichArticle.js code.
  // Since we can't easily mock gemini/googleFactCheck without a test framework,
  // we verify the fallback shape is correct in the source code.
  //
  // NOTE: the enrichment fallback is intentionally FAIL-HONEST. When both AI
  // providers fail it must NOT fabricate a classification — no "world"
  // category, no "neutral" sentiment, no invented trust score/label. Instead
  // it returns explicit nulls plus enrichmentFailed:true, and is deliberately
  // NOT cached so the story stays retriable on a later poll. These assertions
  // were previously written against the old fabricated fallback; they now
  // assert the current honest contract (see enrichArticle.js).
  const enrichCode = require("fs").readFileSync(require("path").resolve(__dirname, "../services/enrichArticle.js"), "utf8");

  const fallbackChecks = [
    { pattern: /category:\s*null/, desc: "fallback category is null (never a fabricated 'world')" },
    { pattern: /enrichmentFailed:\s*true/, desc: "fallback is explicitly flagged enrichmentFailed: true" },
    { pattern: /summary:\s*null/, desc: "fallback summary is null (no fabricated text)" },
    { pattern: /simpleExplanation:\s*null/, desc: "fallback simpleExplanation is null" },
    { pattern: /sentiment:\s*null/, desc: "fallback sentiment is null (never a fabricated 'neutral')" },
    { pattern: /trust:\s*null/, desc: "fallback trust is null (no fabricated score/label)" },
  ];

  for (const { pattern, desc } of fallbackChecks) {
    if (pattern.test(enrichCode)) {
      passed++; console.log(`  PASS: ${desc}`);
    } else { failed++; console.error(`  FAIL: ${desc} - pattern not found in enrichArticle.js`); }
  }

  // Negative guard: the fail-honest contract must NOT reintroduce a fabricated
  // "world" category on the failure path. This locks in the mandate.
  if (!/category:\s*["']world["']/.test(enrichCode)) {
    passed++; console.log("  PASS: fallback never fabricates category: \"world\"");
  } else { failed++; console.error("  FAIL: a fabricated category: \"world\" reappeared in the fallback path"); }

  // Verify cache module exists and has get/set
  const cacheCode = require("fs").readFileSync(require("path").resolve(__dirname, "../services/cache.js"), "utf8");
  if (/get.*set/.test(cacheCode) && /MAX_ENTRIES.*500/.test(cacheCode)) {
    passed++; console.log("  PASS: enrichment cache exists with 500 entry limit");
  } else { failed++; console.error("  FAIL: enrichment cache structure"); }

  return { passed, failed };
}

// ---- MongoDB Index Verification (code-level) ----
function testMongoIndexes() {
  console.log("\n=== MongoDB Index Verification (Code-Level) ===");
  let passed = 0, failed = 0;

  const mongoCode = require("fs").readFileSync(require("path").resolve(__dirname, "../db/mongodb.js"), "utf8");

  const indexChecks = [
    { pattern: /createIndex\(\s*\{\s*id:\s*1\s*\}/, desc: "unique index on id" },
    { pattern: /createIndex\(\s*\{\s*publishedAt:\s*-1\s*\}/, desc: "descending index on publishedAt" },
    { pattern: /createIndex\(\s*\{\s*normalizedUrl:\s*1\s*\}/, desc: "index on normalizedUrl" },
    { pattern: /sparse:\s*true/, desc: "normalizedUrl index is sparse" },
    { pattern: /unique:\s*true.*normalizedUrl|normalizedUrl.*unique:\s*true/, desc: "normalizedUrl index is unique" },
  ];

  for (const { pattern, desc } of indexChecks) {
    if (pattern.test(mongoCode)) {
      passed++; console.log(`  PASS: ${desc}`);
    } else { failed++; console.error(`  FAIL: ${desc} - pattern not found in mongodb.js`); }
  }

  return { passed, failed };
}

// ---- Run all tests ----
async function runAllTests() {
  console.log("Running NextTechDaily Backend Deduplication Tests...\n");

  const results = {};
  results.urlNorm = testUrlNormalization();
  results.titleSim = testTitleSimilarity();
  results.apiDedup = testApiDedup();
  results.scheduler = testSchedulerConfig();
  results.gnewsBudget = await testGnewsBudget();
  results.enrichment = testEnrichmentFallback();
  results.mongoIndexes = testMongoIndexes();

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

runAllTests().catch(err => {
  console.error("Test runner error:", err);
  process.exit(1);
});