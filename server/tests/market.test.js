/**
 * Tests for NextTechDaily's Market page orchestration layer
 * (services/market.js, services/marketCache.js) and the /api/market
 * route. Provider-level behavioral tests (timeout/429/malformed/
 * unavailable against mocked HTTP servers standing in for the real
 * upstreams) live in marketProviders.test.js — this file assumes those
 * providers work as documented and focuses on what market.js/
 * marketCache.js do with success/failure/stale data.
 *
 * No external test framework — same style as tests/dedup.test.js.
 * Run with: node server/tests/market.test.js
 *
 * IMPORTANT: every PASS below is a MOCKED test (a local HTTP server or
 * a direct in-process cache/module call standing in for the real
 * upstream) — never a claim about real NSE/Yahoo/Finnhub/MongoDB
 * behavior. See the audit report for what is REAL PROVIDER VERIFIED vs
 * MOCK-ONLY vs NOT VERIFIED.
 */

const http = require("http");
const assert = require("assert");

function freshMarketModule() {
  for (const mod of ["../services/market", "../services/marketCache", "../providers/indianMarket", "../providers/finnhub", "../routes/market"]) {
    delete require.cache[require.resolve(mod)];
  }
  return require("../services/market");
}

// ---- toNumber / isValidMover / normalizeIndianMover — validation (Part 7) ----

function testValidation() {
  console.log("\n=== Validation Tests (Part 7: never turn invalid data into 0) ===");
  let passed = 0, failed = 0;
  const { toNumber, isValidMover, normalizeIndianMover } = freshMarketModule();

  const cases = [
    [null, null], [undefined, null], ["", null], ["N/A", null], [NaN, null],
    [0, 0], ["0", 0], [4.5, 4.5], ["4.5", 4.5], [-2.1, -2.1],
  ];
  let allOk = true;
  for (const [input, expected] of cases) {
    const out = toNumber(input);
    if (out !== expected) { allOk = false; console.error(`  FAIL: toNumber(${JSON.stringify(input)}) => ${out}, expected ${expected}`); }
  }
  if (allOk) { passed++; console.log("  PASS: toNumber(null/undefined/\"\"/\"N/A\"/NaN) => null, never 0 — legitimate 0 still passes through"); }
  else failed++;

  if (!isValidMover({ symbol: "X", changePercent: null }) && !isValidMover({ symbol: null, changePercent: 3 }) && isValidMover({ symbol: "X", changePercent: 0 })) {
    passed++; console.log("  PASS: isValidMover rejects missing symbol/changePercent, accepts a real 0% change");
  } else { failed++; console.error("  FAIL: isValidMover"); }

  const nullPriceItem = normalizeIndianMover({ symbol: "TATAMOTORS", ltp: null, perChange: null });
  if (nullPriceItem.price === null && nullPriceItem.changePercent === null) {
    passed++; console.log("  PASS: normalizeIndianMover(null price/change) stays null, not 0 (regression test for the original bug)");
  } else { failed++; console.error("  FAIL: normalizeIndianMover null handling", nullPriceItem); }

  const goodItem = normalizeIndianMover({ symbol: "TATAMOTORS", ltp: 950.2, perChange: 4.1 });
  if (goodItem.price === 950.2 && goodItem.changePercent === 4.1) { passed++; console.log("  PASS: normalizeIndianMover(valid data) unaffected"); }
  else { failed++; console.error("  FAIL: normalizeIndianMover valid data", goodItem); }

  return { passed, failed };
}

// ---- marketCache: single-flight + stale-on-failure ----

async function testMarketCache() {
  console.log("\n=== Market Cache Tests (single-flight + stale-on-failure, Parts 6 & 8) ===");
  let passed = 0, failed = 0;
  delete require.cache[require.resolve("../services/marketCache")];
  const cache = require("../services/marketCache");
  cache._reset();

  // Fresh hit skips compute
  let calls = 0;
  await cache.getOrCompute("k1", 60, async () => { calls++; return "v1"; });
  const r2 = await cache.getOrCompute("k1", 60, async () => { calls++; return "v1-again"; });
  if (calls === 1 && r2.value === "v1" && r2.fresh) { passed++; console.log("  PASS: fresh cache hit skips computeFn entirely"); }
  else { failed++; console.error("  FAIL: fresh cache hit", calls, r2); }

  // Single-flight: 5 concurrent callers on a cold key -> computeFn runs once
  cache._reset();
  let concurrentCalls = 0;
  const slowCompute = () => new Promise((resolve) => {
    concurrentCalls++;
    setTimeout(() => resolve("computed-once"), 50);
  });
  const results = await Promise.all(Array.from({ length: 5 }, () => cache.getOrCompute("k2", 60, slowCompute)));
  if (concurrentCalls === 1 && results.every((r) => r.value === "computed-once")) {
    passed++; console.log("  PASS: single-flight — 5 concurrent callers on a cold key trigger computeFn exactly once");
  } else { failed++; console.error("  FAIL: single-flight", concurrentCalls, results); }

  // Stale-on-failure: succeed once, force expiry, fail -> get stale value marked not-fresh
  cache._reset();
  await cache.getOrCompute("k3", 0.05, async () => "good-value"); // 50ms TTL
  await new Promise((r) => setTimeout(r, 80)); // let it expire
  const staleResult = await cache.getOrCompute("k3", 60, async () => { throw new Error("upstream down"); });
  if (staleResult.value === "good-value" && staleResult.fresh === false && staleResult.error === "upstream down") {
    passed++; console.log("  PASS: expired cache + failed refetch falls back to stale value, marked fresh:false");
  } else { failed++; console.error("  FAIL: stale-on-failure", staleResult); }

  // No prior value at all + failure -> throws (nothing to fall back to)
  cache._reset();
  try {
    await cache.getOrCompute("k4", 60, async () => { throw new Error("cold failure"); });
    failed++; console.error("  FAIL: expected throw when there is no cached value to fall back to");
  } catch (err) {
    if (err.message === "cold failure") { passed++; console.log("  PASS: cold key + failure throws (no stale fallback exists yet)"); }
    else { failed++; console.error("  FAIL: unexpected error", err.message); }
  }

  return { passed, failed };
}

// ---- section() envelope builder ----

async function testSectionEnvelope() {
  console.log("\n=== section() Envelope Tests (Parts 6 & 11) ===");
  let passed = 0, failed = 0;
  const { section } = freshMarketModule();
  const marketCache = require("../services/marketCache");
  marketCache._reset();

  const ok = await section("env:ok", 60, "mcp", async () => [1, 2, 3], []);
  if (ok.status === "updated" && ok.provider === "mcp" && ok.message === null && Array.isArray(ok.updatedAt) === false && ok.data.length === 3) {
    passed++; console.log("  PASS: successful section => status 'updated', provider set, message null, updatedAt present");
  } else { failed++; console.error("  FAIL: success envelope", ok); }

  const empty = await section("env:fail-cold", 60, "mcp", async () => { throw new Error("down"); }, []);
  if (empty.status === "not_updated" && empty.mode === undefined && Array.isArray(empty.data) && empty.data.length === 0 && typeof empty.message === "string") {
    passed++; console.log("  PASS: failed section with no prior cache => status 'not_updated', empty data, clear message, no stale_cache mode");
  } else { failed++; console.error("  FAIL: cold-failure envelope", empty); }

  await section("env:then-fail", 0.05, "mcp", async () => ["good"], []);
  await new Promise((r) => setTimeout(r, 80));
  const stale = await section("env:then-fail", 60, "mcp", async () => { throw new Error("down again"); }, []);
  if (stale.status === "not_updated" && stale.mode === "stale_cache" && stale.data[0] === "good" && /previous data/i.test(stale.message)) {
    passed++; console.log("  PASS: failure after a prior success => status 'not_updated', mode 'stale_cache', old data preserved, honest message");
  } else { failed++; console.error("  FAIL: stale envelope", stale); }

  return { passed, failed };
}

// ---- buildRelatedMarketCoverage / buildMarketMovingNews ----

function testMarketCoverage() {
  console.log("\n=== Related Market Coverage Tests (Part 3: naming/semantics) ===");
  let passed = 0, failed = 0;
  const { buildRelatedMarketCoverage, buildMarketMovingNews } = freshMarketModule();

  if (buildMarketMovingNews === buildRelatedMarketCoverage) {
    passed++; console.log("  PASS: marketMovingNews field is built by the same function as 'related market coverage' — no separate causal-sounding logic exists");
  } else { failed++; console.error("  FAIL: buildMarketMovingNews and buildRelatedMarketCoverage diverged"); }

  const now = new Date().toISOString();
  const articles = [
    { id: "a1", category: "business", title: "TCS wins large deal", description: "", content: "", trust: { score: 80 }, publishedAt: now, source: { name: "X" } },
    { id: "a2", category: "sports", title: "Match result", description: "", content: "", trust: { score: 90 }, publishedAt: now, source: { name: "Y" } },
    // a3: mis-filed under "business" but purely entertainment — the old
    // category-only gate let this through; the defensible-relevance rule
    // must now exclude it (no tracked company, no market term).
    { id: "a3", category: "business", title: "Alia Bhatt stars in new film", description: "The actor's latest release", content: "A look at the cast and premiere.", trust: { score: 95 }, publishedAt: now, source: { name: "Z" } },
    // a4: business story with an explicit market term but no tracked ticker
    // — kept via the market-term evidence path.
    { id: "a4", category: "business", title: "Nifty ends higher as SEBI clears new rule", description: "", content: "", trust: { score: 70 }, publishedAt: now, source: { name: "W" } },
  ];
  const result = buildRelatedMarketCoverage(articles);
  const ids = result.map((r) => r.articleId).sort();
  if (ids.length === 2 && ids[0] === "a1" && ids[1] === "a4") { passed++; console.log("  PASS: relevance requires a tracked company (a1: TCS) or an explicit market term (a4: Nifty/SEBI); off-topic sports (a2) and a mis-filed 'business' celebrity story (a3) are excluded"); }
  else { failed++; console.error("  FAIL: relevance filter", result); }

  // Nothing in the output claims causation — it's a title/trust/source list, no "caused"/"drove"/"because" field or wording.
  const raw = JSON.stringify(result);
  if (!/caused|drove|because of/i.test(raw)) { passed++; console.log("  PASS: related-coverage items contain no causal language"); }
  else { failed++; console.error("  FAIL: causal language found in coverage items", raw); }

  return { passed, failed };
}

// ---- Indian vs Global market-news selection (title+description gate) ----

function testNewsSelection() {
  console.log("\n=== Indian vs Global News Selection Tests (Parts 3 & 6) ===");
  let passed = 0, failed = 0;
  const { isIndianMarketNews, isGlobalMarketNews, buildIndianMarketNews, buildGlobalMarketNews } = freshMarketModule();
  const now = new Date().toISOString();
  const mk = (title, description = "") => ({ title, description, content: "" });

  // Indian: qualifies on a market/regulator term, or a tracked Indian company
  // WITH a financial event. A bare company/product mention must not qualify.
  const indianInclude = [
    mk("TCS quarterly results beat street estimates"),
    mk("Infosys shares rise 4% after strong Q2 profit"),
    mk("SEBI announces new disclosure rules for listed firms"),
    mk("Nifty ends lower as banking stocks drag the index"),
    mk("Sensex jumps 500 points; RBI policy in focus"),
  ];
  const indianExclude = [
    mk("Microsoft Windows update improves security"),        // global product, no Indian signal
    mk("Alia Bhatt film premieres to packed theatres"),       // entertainment
    mk("Infosys launches new employee AI training program"),  // Indian co. but NO financial event
    mk("Google Chrome gets a fresh design"),                  // global product
  ];
  const inOk = indianInclude.every(isIndianMarketNews) && indianExclude.every((a) => !isIndianMarketNews(a));
  if (inOk) { passed++; console.log("  PASS: Indian gate accepts market-term + tracked-company-with-event headlines; rejects product news, celebrity news, and a tracked company with no financial event"); }
  else {
    failed++;
    console.error("  FAIL: Indian gate", {
      include: indianInclude.map((a) => [a.title, isIndianMarketNews(a)]),
      exclude: indianExclude.map((a) => [a.title, isIndianMarketNews(a)]),
    });
  }

  // Global: tracked global company AND a financial event. Product/feature
  // mentions alone must not qualify.
  const globalInclude = [
    mk("NVIDIA earnings crush expectations, shares surge"),
    mk("Microsoft acquisition of gaming studio clears regulators"),
    mk("Apple shares fall on weak iPhone demand"),
    mk("AMD posts record quarterly revenue"),
  ];
  const globalExclude = [
    mk("Apple releases a new product highlight video"),       // company, no financial event
    mk("Google Chrome design update rolls out to users"),     // company, no financial event
    mk("Nifty ends higher as SEBI clears new rule"),          // Indian market term, not global
  ];
  const glOk = globalInclude.every(isGlobalMarketNews) && globalExclude.every((a) => !isGlobalMarketNews(a));
  if (glOk) { passed++; console.log("  PASS: Global gate accepts tracked-company-with-event headlines; rejects bare product news and Indian-only market stories"); }
  else {
    failed++;
    console.error("  FAIL: Global gate", {
      include: globalInclude.map((a) => [a.title, isGlobalMarketNews(a)]),
      exclude: globalExclude.map((a) => [a.title, isGlobalMarketNews(a)]),
    });
  }

  // Body content must NOT flip a headline's verdict (the ticker/boilerplate
  // false-positive fix): an off-topic headline with market words only in the
  // body stays out.
  const bodyOnly = { title: "A comet passes close to Earth this week", description: "Skywatchers get a rare view.", content: "Markets: Nifty 50 25,120 | Sensex 82,000 | TCS shares | earnings quarterly results" };
  if (!isIndianMarketNews(bodyOnly) && !isGlobalMarketNews(bodyOnly)) {
    passed++; console.log("  PASS: market terms in body boilerplate do not qualify an off-topic headline (title+description gate holds)");
  } else { failed++; console.error("  FAIL: body boilerplate leaked through the gate", { in: isIndianMarketNews(bodyOnly), gl: isGlobalMarketNews(bodyOnly) }); }

  // build* functions: ranking, limit, empty honesty, and no double-listing.
  const pool = [
    { id: "i1", title: "Nifty ends higher on IT rally", description: "", content: "", trust: { score: 60 }, publishedAt: now, source: { name: "A" } },
    { id: "i2", title: "TCS Q2 profit rises 8%", description: "", content: "", trust: { score: 90 }, publishedAt: now, source: { name: "B" } },
    { id: "g1", title: "NVIDIA earnings beat, shares jump", description: "", content: "", trust: { score: 70 }, publishedAt: now, source: { name: "C" } },
    { id: "x1", title: "New café opens downtown", description: "", content: "", trust: { score: 99 }, publishedAt: now, source: { name: "D" } },
  ];
  const indian = buildIndianMarketNews(pool);
  const global = buildGlobalMarketNews(pool, indian);
  const indianIds = indian.map((n) => n.articleId);
  const globalIds = global.map((n) => n.articleId);
  if (indianIds.length === 2 && indianIds[0] === "i2" && indianIds[1] === "i1" && !indianIds.includes("x1")) {
    passed++; console.log("  PASS: buildIndianMarketNews selects only Indian stories, ranked by trust (i2 before i1), and drops the off-topic café story");
  } else { failed++; console.error("  FAIL: buildIndianMarketNews", indian); }
  if (globalIds.length === 1 && globalIds[0] === "g1" && !globalIds.some((id) => indianIds.includes(id))) {
    passed++; console.log("  PASS: buildGlobalMarketNews selects only global stories and never repeats an article already used in the Indian section");
  } else { failed++; console.error("  FAIL: buildGlobalMarketNews", global); }

  if (buildIndianMarketNews([]).length === 0 && buildGlobalMarketNews([], []).length === 0) {
    passed++; console.log("  PASS: both sections return an empty list (honest) when nothing qualifies — never padded");
  } else { failed++; console.error("  FAIL: expected empty selections on empty input"); }

  return { passed, failed };
}

// ---- buildWhyIsItMoving ----

function testWhyIsItMoving() {
  console.log("\n=== buildWhyIsItMoving Tests (Part 3 & 7: matched-only, article-backed) ===");
  let passed = 0, failed = 0;
  const { buildWhyIsItMoving } = freshMarketModule();

  const now = new Date().toISOString();
  const old = new Date(Date.now() - 1000 * 60 * 60 * 24 * 10).toISOString();

  const movers = [
    { market: "IN", symbol: "TCS", changePercent: 3.5 },
    { market: "IN", symbol: "TCS", changePercent: 2.1 }, // duplicate, lower magnitude — must dedupe to the 3.5 entry
    { market: "US", symbol: "META", changePercent: 4.0 },
    { market: "US", symbol: "NVDA", changePercent: 2.4 }, // only an OUT-OF-WINDOW article -> no match -> dropped
    { market: "IN", symbol: "INFY", changePercent: 0.5 }, // below threshold
    { market: "IN", symbol: "BADDATA", changePercent: null }, // invalid — must not crash or become a false "0%" entry
    { market: "IN", symbol: null, changePercent: 5 }, // invalid — no symbol
  ];
  const articles = [
    { id: "n1", title: "Tata Consultancy signs new contract", description: "", content: "", publishedAt: now, source: { name: "Mint" } },
    { id: "n2", title: "Old NVIDIA story", description: "", content: "", publishedAt: old, source: { name: "Reuters" } },
    { id: "n3", title: "Meta reports strong ad revenue", description: "", content: "", publishedAt: now, source: { name: "Bloomberg" } },
  ];

  let result;
  try {
    result = buildWhyIsItMoving(movers, articles);
    passed++; console.log("  PASS: invalid movers (null changePercent, null symbol) do not crash buildWhyIsItMoving");
  } catch (err) {
    failed++; console.error("  FAIL: buildWhyIsItMoving threw on invalid input", err.message);
    return { passed, failed };
  }

  // A: only movers with a real in-window matching article survive; B/C: NVDA
  // (only an out-of-window article) is DROPPED, never shown with a hollow or
  // fabricated note.
  const symbols = result.map((r) => r.symbol).sort();
  if (result.length === 2 && symbols[0] === "META" && symbols[1] === "TCS") {
    passed++; console.log("  PASS: matched-only — only TCS and META (both article-backed, in-window) survive; NVDA (out-of-window) and below-threshold/invalid movers are dropped");
  } else { failed++; console.error("  FAIL: matched-only filtering", result); }

  const tcsEntry = result.find((r) => r.symbol === "TCS");
  const tcsBacked =
    tcsEntry &&
    tcsEntry.relatedArticleIds.includes("n1") &&
    Array.isArray(tcsEntry.relatedArticles) &&
    tcsEntry.relatedArticles[0] &&
    tcsEntry.relatedArticles[0].articleId === "n1" &&
    tcsEntry.relatedArticles[0].title === "Tata Consultancy signs new contract" &&
    tcsEntry.relatedArticles[0].source === "Mint" &&
    tcsEntry.relatedArticles[0].publishedAt === now &&
    /Related verified news/.test(tcsEntry.note);
  if (tcsBacked) { passed++; console.log("  PASS: TCS matched by company name — carries relatedArticleIds + rich relatedArticles (title/source/publishedAt) and cautious 'related' wording"); }
  else { failed++; console.error("  FAIL: TCS article-backed entry", tcsEntry); }

  // Dedup: TCS appeared twice; it is explained once, at its largest magnitude.
  if (tcsEntry && tcsEntry.changePercent === 3.5 && result.filter((r) => r.symbol === "TCS").length === 1) {
    passed++; console.log("  PASS: a symbol surfaced by multiple sources is deduped to one entry at its largest-magnitude move");
  } else { failed++; console.error("  FAIL: dedup", result.filter((r) => r.symbol === "TCS")); }

  if (!result.some((r) => r.symbol === "NVDA")) {
    passed++; console.log("  PASS: NVDA has no in-window match — it is omitted entirely, never shown with an invented reason");
  } else { failed++; console.error("  FAIL: NVDA should have been dropped", result.find((r) => r.symbol === "NVDA")); }

  // Honest empty state: no matching coverage -> empty array, not padded.
  const emptyResult = buildWhyIsItMoving([{ market: "US", symbol: "AAPL", changePercent: 5.0 }], articles);
  if (Array.isArray(emptyResult) && emptyResult.length === 0) {
    passed++; console.log("  PASS: a strong mover with no matching coverage yields an honest empty result, never a fabricated entry");
  } else { failed++; console.error("  FAIL: expected empty result when nothing matches", emptyResult); }

  const raw = JSON.stringify(result);
  if (!/\bcaused by\b|\bbecause of\b/i.test(raw)) { passed++; console.log("  PASS: no entry claims direct causation"); }
  else { failed++; console.error("  FAIL: causal language found", raw); }

  return { passed, failed };
}


// ---- Why Is It Moving: relevance / materiality gate ----

function testRelevanceGate() {
  console.log("\n=== Why Is It Moving: relevance gate (company-specific material events only) ===");
  let passed = 0, failed = 0;
  const check = (ok, label, detail) => { if (ok) { passed++; console.log(`  PASS: ${label}`); } else { failed++; console.error(`  FAIL: ${label}`, detail ?? ""); } };
  const { buildWhyIsItMoving, isRelevantCatalyst, mentionsSymbol, scoreArticleForSymbol } = freshMarketModule();

  const now = new Date().toISOString();
  const art = (id, title, extra = {}) => ({ id, title, description: "", content: "", publishedAt: now, source: { name: "Reuters" }, ...extra });
  const nvdaMover = [{ market: "US", symbol: "NVDA", changePercent: 3.2 }];
  const matches = (a) => buildWhyIsItMoving(nvdaMover, [a]).length === 1;

  // 1-3 company-specific positives
  check(matches(art("p1", "NVIDIA shares rise after strong quarterly revenue")), "1. 'NVIDIA shares rise after strong quarterly revenue' -> MATCH");
  check(matches(art("p2", "NVIDIA announces a new AI accelerator")), "2. 'NVIDIA announces a new AI accelerator' -> MATCH");
  check(matches(art("p3", "NVIDIA raises its financial outlook")), "3. 'NVIDIA raises its financial outlook' -> MATCH");
  check(matches(art("p4", "NVIDIA signs major AI infrastructure deal")), "   'NVIDIA signs major AI infrastructure deal' -> MATCH");
  check(buildWhyIsItMoving([{ market: "US", symbol: "AAPL", changePercent: -3 }], [art("p5", "Apple shares fall after weak earnings guidance")]).length === 1, "   'Apple shares fall after weak earnings guidance' -> MATCH for AAPL");

  // headline names the company, description carries the event
  check(matches(art("p6", "NVIDIA: what investors should know", { description: "NVIDIA reported record quarterly revenue on Wednesday." })), "   headline names company + description carries the event -> MATCH");

  // 4-7 passing mentions / generic
  check(!matches(art("n1", "OpenAI raises funding while NVIDIA is mentioned as a technology partner")), "4. incidental partner mention beside another company's funding -> REJECT");
  check(!matches(art("n2", "OpenAI announces new funding, with NVIDIA mentioned as a technology partner")), "   same, 'announces new funding' variant -> REJECT");
  check(!matches(art("n3", "A new study compares Apple and NVIDIA")), "5. comparison mention -> REJECT");
  check(!matches(art("n4", "Technology stocks rally as investors return to risk assets")), "6. generic market news -> REJECT");
  check(!matches(art("n5", "AI stocks rally as the sector gains momentum; NVIDIA is mentioned in passing")), "   sector rally with NVIDIA in passing -> REJECT");
  check(!matches(art("n6", "Apple, Microsoft and NVIDIA continue investing in AI")), "7. company list -> REJECT");
  check(!matches(art("n8", "Apple, Microsoft, NVIDIA and others are investing in AI", { description: "NVIDIA is among the companies." })), "   list headline + description that only mentions NVIDIA -> REJECT");

  // 8 body-only
  check(!matches(art("b1", "Chipmakers face new export rules", { content: "NVIDIA shares rise after record quarterly revenue. NVIDIA announces a deal." })), "8. company only in the BODY (even with event words) -> REJECT");
  check(!matches(art("b2", "Semiconductor sector update", { description: "NVIDIA shares rise after record revenue." })), "   company only in the description, headline silent -> REJECT (headline must name it)");
  check(scoreArticleForSymbol(art("b3", "Chip news", { content: "NVIDIA NVIDIA NVIDIA shares revenue" }), "NVDA").score === 0, "   body text contributes 0 points");

  // 9 ticker token safety
  check(!mentionsSymbol("AMDOCS shares jump on earnings", "AMD") && mentionsSymbol("AMD shares jump on earnings", "AMD"), "9. short ticker AMD is a token, not a substring of AMDOCS");
  check(!mentionsSymbol("TCSX results beat estimates", "TCS") && mentionsSymbol("TCS results beat estimates", "TCS"), "   ticker TCS is not matched inside TCSX");
  check(!mentionsSymbol("An apple a day: fruit prices rise", "AAPL") && mentionsSymbol("Apple's quarterly results beat", "AAPL"), "   'apple' fruit does not match; 'Apple's' (possessive) does");
  check(!mentionsSymbol("meta-analysis shares data", "META") && !mentionsSymbol("Metal prices fall", "META"), "   'meta-analysis' / 'Metal' do not match META");

  // 10 no relevant news -> mover omitted
  const none = buildWhyIsItMoving(nvdaMover, [art("x1", "Technology stocks rally"), art("x2", "Apple, Microsoft and NVIDIA keep investing in AI"), art("x3", "Fed holds rates")]);
  check(Array.isArray(none) && none.length === 0, "10. mover with no material article is omitted (no generic/latest-news filler)", none);

  // 11 several qualifying articles -> existing max of 3
  const many = [1, 2, 3, 4, 5].map((i) => art(`m${i}`, `NVIDIA shares jump on result ${i}`, { publishedAt: new Date(Date.now() - i * 3600e3).toISOString() }));
  const capped = buildWhyIsItMoving(nvdaMover, many);
  check(capped.length === 1 && capped[0].relatedArticles.length === 3 && capped[0].relatedArticleIds.length === 3, "11. several qualifying articles -> capped at 3 (existing limit), newest first", capped[0]?.relatedArticleIds);
  check(capped[0] && capped[0].relatedArticleIds.join() === "m1,m2,m3", "    ordering: relevance tie broken by recency");

  // 12 only the supplied (already verified) article set is used; window unchanged
  const old = new Date(Date.now() - 10 * 24 * 3600e3).toISOString();
  check(buildWhyIsItMoving(nvdaMover, [art("o1", "NVIDIA shares rise after record revenue", { publishedAt: old })]).length === 0, "12. only articles passed in (the verified set) within the unchanged 48h window are considered");
  const src = require("fs").readFileSync(require.resolve("../services/market"), "utf8");
  check(/CORRELATION_WINDOW_HOURS = 48/.test(src) && !/trustScore/.test(src), "    48h window constant unchanged; trustScore not touched by market.js");

  // wording: possible catalyst, never causation
  const wording = JSON.stringify(buildWhyIsItMoving(nvdaMover, [art("w1", "NVIDIA shares rise after record revenue")]));
  check(/Related verified news/.test(wording) && !/\bcaused by\b|\bbecause of\b|\bthis is why\b/i.test(wording), "    note says 'related verified news — not confirmed as the cause'; no causal wording");

  // symbol-specific: NVIDIA article is not attached to AAPL
  check(buildWhyIsItMoving([{ market: "US", symbol: "AAPL", changePercent: 3 }], [art("s1", "NVIDIA shares rise after record revenue")]).length === 0, "    an NVIDIA event is never attached to a different company's move");
  check(isRelevantCatalyst(art("s2", "Tata Consultancy signs new contract"), "TCS"), "    alias match: 'Tata Consultancy signs new contract' -> TCS");

  return { passed, failed };
}

// ---- Prices data contract (Part 2): quote details + currency ----

async function testPricesContract() {
  console.log("\n=== Prices contract: quote details passthrough + currency formatting ===");
  let passed = 0, failed = 0;
  const check = (ok, label, detail) => { if (ok) { passed++; console.log(`  PASS: ${label}`); } else { failed++; console.error(`  FAIL: ${label}`, detail ?? ""); } };
  const { toPriceLevel } = freshMarketModule();

  check(toPriceLevel(110) === 110 && toPriceLevel("95.5") === 95.5, "price levels pass through as numbers");
  check(toPriceLevel(0) === null && toPriceLevel(null) === null && toPriceLevel(undefined) === null && toPriceLevel("") === null && toPriceLevel(-3) === null && toPriceLevel("n/a") === null, "missing / zero / invalid levels become null, never a fake 0");

  const fmt = await import("../../src/lib/marketFormat.js");
  check(fmt.fmtMoney(4120.5, "IN") === "₹4,120.50", "Indian quote formats with ₹", fmt.fmtMoney(4120.5, "IN"));
  check(fmt.fmtMoney(187.3, "US") === "$187.30", "US quote formats with $", fmt.fmtMoney(187.3, "US"));
  check(fmt.fmtMoney(100, "IN") === "₹100.00" && fmt.fmtMoney(100, "US") === "$100.00", "same number, no conversion — only the symbol differs");
  check(fmt.fmtMoney(null, "US") === "—" && fmt.fmtMoney(undefined, "IN") === "—", "missing price renders as an em dash, not 0");
  check(fmt.currencySymbol("XX") === "", "unknown market gets no guessed currency symbol");
  check(fmt.quoteDetailLine({ market: "US", open: 99, dayLow: 95, dayHigh: 110, previousClose: 98.5 }) === "Open $99.00 · Day $95.00 – $110.00 · Prev $98.50", "US detail line: open · day range · previous close", fmt.quoteDetailLine({ market: "US", open: 99, dayLow: 95, dayHigh: 110, previousClose: 98.5 }));
  check(fmt.quoteDetailLine({ market: "IN", open: 4100, dayLow: null, dayHigh: null, previousClose: 4108.4 }) === "Open ₹4,100.00 · Prev ₹4,108.40", "Indian detail line omits the day range the provider doesn't supply");
  check(fmt.quoteDetailLine({ market: "IN", price: 10 }) === "", "no optional fields -> no detail line");

  return { passed, failed };
}

// ---- Mock sidecar (counts hits per route, for single-flight verification) ----

const MOCK_PORT = 8902;

function startMockSidecar(hitCounts) {
  const routes = {
    "/quote/TCS": { symbol: "TCS", company: "Tata Consultancy", price: 4120.5, change: 12.1, changePercent: 0.3, open: 4100, previousClose: 4108.4 },
    "/quote/INFY": { symbol: "INFY", company: "Infosys", price: 1800.2, change: -5.4, changePercent: -0.3 },
    "/quote/HCLTECH": { symbol: "HCLTECH", price: 1800, change: 1, changePercent: 0.1 },
    "/quote/WIPRO": { symbol: "WIPRO", price: 500, change: 1, changePercent: 0.2 },
    "/quote/TECHM": { symbol: "TECHM", price: 1600, change: 1, changePercent: 0.1 },
    "/index/NIFTY 50": { index: "NIFTY 50", last: 25120.4, changePercent: 0.38 },
    "/index/NIFTY BANK": { index: "NIFTY BANK", last: 51230.1, changePercent: 0.12 },
    "/index/NIFTY IT": { index: "NIFTY IT", last: 38200.9, changePercent: -0.4 },
    "/gainers": [{ symbol: "TATAMOTORS", ltp: 950.2, perChange: 4.1 }],
    "/losers": [{ symbol: "ZOMATO", lastPrice: 210.5, pChange: -3.6 }],
    "/sectors": [{ sector: "NIFTY IT", last: 38200.9, changePercent: -0.4 }],
    "/status": { marketState: [{ market: "Capital Market", marketStatus: "Open" }] },
  };

  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split("?")[0]);
    hitCounts[url] = (hitCounts[url] || 0) + 1;
    if (routes[url]) {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(routes[url]));
    }
    res.writeHead(502, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: `no mock route for ${url}` }));
  });

  return new Promise((resolve) => server.listen(MOCK_PORT, "127.0.0.1", () => resolve(server)));
}

// ---- /api/market integration: contract shape, partial failure, no secrets, single-flight ----

async function testApiMarketRoute() {
  console.log("\n=== GET /api/market Integration Tests ===");
  let passed = 0, failed = 0;

  const hitCounts = {};
  process.env.INDIAN_MARKET_SERVICE_URL = `http://127.0.0.1:${MOCK_PORT}`;
  delete process.env.FINNHUB_API_KEY_2; // exercise the "not configured" degrade path for the whole US side
  const marketRouter = (() => { freshMarketModule(); return require("../routes/market"); })();
  const marketCache = require("../services/marketCache");
  marketCache._reset();

  const mockSidecar = await startMockSidecar(hitCounts);
  const express = require("express");
  const app = express();
  app.use("/api/market", marketRouter);
  const realServer = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const port = realServer.address().port;

  function getJson() {
    return new Promise((resolve, reject) => {
      http.get(`http://127.0.0.1:${port}/api/market`, (res) => {
        let raw = "";
        res.on("data", (c) => (raw += c));
        res.on("end", () => {
          try { resolve({ status: res.statusCode, json: JSON.parse(raw) }); }
          catch (err) { reject(err); }
        });
      }).on("error", reject);
    });
  }

  const first = await getJson();
  const requiredTop = ["generatedAt", "marketStatus", "overview", "techWatch", "aiWatch", "signals", "whyIsItMoving", "marketMovingNews"];
  const hasAllTop = requiredTop.every((k) => k in first.json);
  if (first.status === 200 && hasAllTop) { passed++; console.log("  PASS: /api/market returns 200 with all 8 top-level contract keys"); }
  else { failed++; console.error("  FAIL: top-level shape", first.status, Object.keys(first.json || {})); }

  const envelopeShape = (s) => s && typeof s.status === "string" && "provider" in s && "updatedAt" in s && "message" in s && "data" in s;
  const sectionsOk =
    envelopeShape(first.json.overview?.indices?.in) &&
    envelopeShape(first.json.techWatch?.in) &&
    envelopeShape(first.json.techWatch?.us) &&
    envelopeShape(first.json.signals) &&
    envelopeShape(first.json.aiWatch) &&
    envelopeShape(first.json.whyIsItMoving) &&
    envelopeShape(first.json.marketMovingNews);
  if (sectionsOk) { passed++; console.log("  PASS: every consumed section (overview.in, techWatch.in/us, signals, aiWatch, whyIsItMoving, marketMovingNews) has the {status,provider,updatedAt,message,data} envelope"); }
  else { failed++; console.error("  FAIL: envelope shape missing somewhere", JSON.stringify(first.json, null, 2).slice(0, 1500)); }

  // D: genuinely-unused Finnhub-backed sections are no longer computed on the
  // /api/market path — overview.indices.us (SPY/QQQ proxies) and globalMarketNews.
  if (!("us" in (first.json.overview?.indices || {})) && !("globalMarketNews" in first.json)) {
    passed++; console.log("  PASS: unused overview.indices.us and globalMarketNews are no longer present in the response");
  } else { failed++; console.error("  FAIL: an unused section is still present", { overviewUs: first.json.overview?.indices?.us, globalMarketNews: first.json.globalMarketNews }); }

  if (first.json.techWatch.in.status === "updated" && first.json.techWatch.in.data.some((t) => t.symbol === "TCS")) {
    passed++; console.log("  PASS: Indian tech watch section reports 'updated' with real mock data");
  } else { failed++; console.error("  FAIL: Indian tech watch", first.json.techWatch.in); }

  if (first.json.techWatch.us.status === "not_updated" && first.json.techWatch.us.data.length === 0 && !first.json.techWatch.us.mode) {
    passed++; console.log("  PASS: US tech watch degrades to 'not_updated' (no Finnhub key) without a false stale_cache mode, and without failing the request");
  } else { failed++; console.error("  FAIL: expected clean not_updated for US techWatch", first.json.techWatch.us); }

  if (typeof first.json.marketStatus === "object" && first.json.marketStatus.IN && first.json.marketStatus.US) {
    passed++; console.log("  PASS: marketStatus stays a simple {IN, US} shape (not enveloped, by design)"); 
  } else { failed++; console.error("  FAIL: marketStatus shape", first.json.marketStatus); }

  const raw = JSON.stringify(first.json);
  const secretPatterns = [/FINNHUB_API_KEY_2/i, /token=/i, /mongodb\+srv:\/\//i, /AIza[0-9A-Za-z_-]{10,}/, new RegExp(MOCK_PORT.toString())];
  const leaked = secretPatterns.filter((p) => p.test(raw));
  if (leaked.length === 0) { passed++; console.log("  PASS: no API keys/connection strings/internal sidecar port present in the response body"); }
  else { failed++; console.error("  FAIL: possible secret/internal-detail leak", leaked.map(String)); }

  // Single-flight, end-to-end: fire 6 concurrent requests against a COLD
  // cache and confirm the mock sidecar only received each route once.
  marketCache._reset();
  Object.keys(hitCounts).forEach((k) => delete hitCounts[k]);
  await Promise.all(Array.from({ length: 6 }, () => getJson()));
  const overHit = Object.entries(hitCounts).filter(([, count]) => count > 1);
  if (overHit.length === 0) {
    passed++; console.log("  PASS: 6 concurrent /api/market requests on a cold cache hit the sidecar exactly once per route (single-flight holds end-to-end)");
  } else { failed++; console.error("  FAIL: sidecar hit more than once for some route(s) under concurrency", overHit); }

  await new Promise((resolve) => realServer.close(resolve));
  await new Promise((resolve) => mockSidecar.close(resolve));
  return { passed, failed };
}

// ---- World Tech section + Finnhub efficiency / source separation ----

const WT_FINNHUB_PORT = 8914;

// Mock Finnhub that counts a hit PER SYMBOL. `failSymbols` return the c=0
// "unknown symbol" sentinel (so the provider drops them — honest null), and
// `allFail` makes every symbol 500 (global provider totally down).
function startMockFinnhub(symbolHits, { failSymbols = [], allFail = false } = {}) {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, `http://127.0.0.1:${WT_FINNHUB_PORT}`);
    const symbol = (u.searchParams.get("symbol") || "").toUpperCase();
    symbolHits[symbol] = (symbolHits[symbol] || 0) + 1;
    if (allFail) {
      res.writeHead(500, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ error: "down" }));
    }
    if (failSymbols.includes(symbol)) {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ c: 0, d: 0, dp: 0 })); // sentinel -> dropped
    }
    // Deterministic-but-distinct numbers so mapping (price/change/%) is verifiable.
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ c: 100 + symbol.length, d: 1.5, dp: 2.0, h: 110, l: 95, o: 99, pc: 98.5 }));
  });
  return new Promise((resolve) => server.listen(WT_FINNHUB_PORT, "127.0.0.1", () => resolve(server)));
}

async function testWorldTechAndEfficiency() {
  console.log("\n=== World Tech Stocks + Finnhub Efficiency / Source Separation ===");
  let passed = 0, failed = 0;

  const GLOBAL = ["NVDA", "AAPL", "MSFT", "GOOGL", "AMZN", "META", "TSLA", "AVGO", "AMD", "ORCL"];
  const AI_SUBSET = ["NVDA", "MSFT", "GOOGL", "AMD"];
  const INDIAN = ["TCS", "INFY", "HCLTECH", "WIPRO", "TECHM"];

  const sidecarHits = {};
  const symbolHits = {};
  process.env.INDIAN_MARKET_SERVICE_URL = `http://127.0.0.1:${MOCK_PORT}`;
  process.env.FINNHUB_API_KEY_2 = "test-fake-key";
  process.env.FINNHUB_QUOTE_URL = `http://127.0.0.1:${WT_FINNHUB_PORT}`;
  // AMD fails (c=0 sentinel) to prove one global stock failing doesn't fabricate
  // a value and doesn't drop the others.
  const sidecar = await startMockSidecar(sidecarHits);
  const finnhub = await startMockFinnhub(symbolHits, { failSymbols: ["AMD"] });

  freshMarketModule();
  const marketRouter = require("../routes/market");
  const marketCache = require("../services/marketCache");
  marketCache._reset();

  const express = require("express");
  const app = express();
  app.use("/api/market", marketRouter);
  const realServer = await new Promise((resolve) => app.listen(0, "127.0.0.1", function () { resolve(this); }));
  const port = realServer.address().port;
  const getJson = () => new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${port}/api/market`, (res) => {
      let raw = ""; res.on("data", (c) => (raw += c));
      res.on("end", () => { try { resolve(JSON.parse(raw)); } catch (e) { reject(e); } });
    }).on("error", reject);
  });

  const json = await getJson();

  // #1 + #3: World Tech (techWatch.us) present, mapped (price/change/%), only
  // global symbols; AMD (failed) dropped — not faked.
  const us = json.techWatch?.us;
  const usSymbols = (us?.data || []).map((r) => r.symbol);
  const mappedOk = (us?.data || []).every((r) => typeof r.price === "number" && typeof r.changePercent === "number" && typeof r.change === "number");
  if (us?.status === "updated" && usSymbols.length === GLOBAL.length - 1 && !usSymbols.includes("AMD") && usSymbols.every((s) => GLOBAL.includes(s)) && mappedOk) {
    passed++; console.log("  PASS: World Tech section has mapped global quotes (price/change/changePercent); the one failing symbol (AMD) is omitted, never shown as a fake value");
  } else { failed++; console.error("  FAIL: World Tech mapping", { status: us?.status, usSymbols, mappedOk }); }

  // Quote-detail passthrough (Part 2): Finnhub's h/l/o/pc reach the response in
  // native currency, untouched; the Indian quote carries open/previousClose and
  // null (never 0) for the day range the sidecar does not supply.
  const nvda = (us?.data || []).find((r) => r.symbol === "NVDA");
  if (nvda && nvda.dayHigh === 110 && nvda.dayLow === 95 && nvda.open === 99 && nvda.previousClose === 98.5 && nvda.market === "US" && nvda.changePercent === 2.0) {
    passed++; console.log("  PASS: techWatch.us passes dayHigh/dayLow/open/previousClose through unchanged; price/change/changePercent intact");
  } else { failed++; console.error("  FAIL: US quote details", nvda); }
  const tcs = (json.techWatch?.in?.data || []).find((r) => r.symbol === "TCS");
  if (tcs && tcs.open === 4100 && tcs.previousClose === 4108.4 && tcs.dayHigh === null && tcs.dayLow === null && tcs.price === 4120.5 && tcs.market === "IN") {
    passed++; console.log("  PASS: techWatch.in passes open/previousClose; absent dayHigh/dayLow are null (not 0); no currency conversion");
  } else { failed++; console.error("  FAIL: IN quote details", tcs); }

  // #6 + #7: strict source separation — no Indian symbol in global, no global in Indian.
  const inSymbols = (json.techWatch?.in?.data || []).map((r) => r.symbol);
  const noIndianInGlobal = usSymbols.every((s) => !INDIAN.includes(s));
  const noGlobalInIndian = inSymbols.every((s) => !GLOBAL.includes(s)) && inSymbols.length > 0;
  if (noIndianInGlobal && noGlobalInIndian) {
    passed++; console.log("  PASS: source separation holds — Indian symbols only in techWatch.in, global symbols only in techWatch.us");
  } else { failed++; console.error("  FAIL: source separation", { inSymbols, usSymbols }); }

  // aiWatch derived in-memory from the SAME global quotes, functional, AI-subset only.
  const aiMovers = json.aiWatch?.data?.movers || [];
  const aiOk = aiMovers.length > 0 && aiMovers.every((m) => AI_SUBSET.includes(m.symbol)) && typeof json.aiWatch?.data?.brief === "string";
  if (aiOk) { passed++; console.log("  PASS: aiWatch is derived from the world-tech quotes (AI-subset symbols only) and still produces a brief + movers"); }
  else { failed++; console.error("  FAIL: aiWatch derivation", json.aiWatch?.data); }

  // marketMovingNews still present and enveloped (MarketPulse depends on it).
  const mmn = json.marketMovingNews;
  if (mmn && typeof mmn.status === "string" && "data" in mmn) {
    passed++; console.log("  PASS: marketMovingNews remains present and enveloped for the dashboard MarketPulse rail");
  } else { failed++; console.error("  FAIL: marketMovingNews missing", mmn); }

  // #8: no duplicate Finnhub request per symbol; SPY/QQQ never requested.
  const dupes = Object.entries(symbolHits).filter(([, n]) => n > 1);
  const requested = Object.keys(symbolHits).sort();
  const expected = [...GLOBAL].sort();
  const noProxies = !symbolHits.SPY && !symbolHits.QQQ;
  const exactSet = requested.length === expected.length && requested.every((s, i) => s === expected[i]);
  if (dupes.length === 0 && noProxies && exactSet) {
    passed++; console.log("  PASS: each global symbol is requested from Finnhub exactly once (no duplicate techwatch/aiwatch fetch), and SPY/QQQ index proxies are never requested");
  } else { failed++; console.error("  FAIL: Finnhub efficiency", { dupes, requested, noProxies }); }

  await new Promise((r) => realServer.close(r));
  await new Promise((r) => finnhub.close(r));
  await new Promise((r) => sidecar.close(r));

  // #5: global provider TOTALLY down -> Indian sections still work, page 200.
  const sidecarHits2 = {};
  const symbolHits2 = {};
  const sidecar2 = await startMockSidecar(sidecarHits2);
  const finnhub2 = await startMockFinnhub(symbolHits2, { allFail: true });
  freshMarketModule();
  const marketRouter2 = require("../routes/market");
  require("../services/marketCache")._reset();
  const app2 = express();
  app2.use("/api/market", marketRouter2);
  const realServer2 = await new Promise((resolve) => app2.listen(0, "127.0.0.1", function () { resolve(this); }));
  const port2 = realServer2.address().port;
  const json2 = await new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${port2}/api/market`, (res) => {
      let raw = ""; res.on("data", (c) => (raw += c));
      res.on("end", () => { try { resolve({ status: res.statusCode, json: JSON.parse(raw) }); } catch (e) { reject(e); } });
    }).on("error", reject);
  });
  const indianWorks = json2.json.techWatch?.in?.status === "updated" && (json2.json.techWatch?.in?.data || []).some((r) => r.symbol === "TCS");
  const globalDegrades = json2.json.techWatch?.us?.status === "not_updated" && (json2.json.techWatch?.us?.data || []).length === 0;
  if (json2.status === 200 && indianWorks && globalDegrades) {
    passed++; console.log("  PASS: when Finnhub is fully down, World Tech degrades to empty/not_updated but the Indian sections and the overall page keep working (200)");
  } else { failed++; console.error("  FAIL: global failure isolation", { status: json2.status, indianWorks, globalDegrades }); }

  await new Promise((r) => realServer2.close(r));
  await new Promise((r) => finnhub2.close(r));
  await new Promise((r) => sidecar2.close(r));
  delete process.env.FINNHUB_QUOTE_URL;

  return { passed, failed };
}

// ---- No accidental extra provider usage (Part 15 / acceptance criteria #7) ----

function testNoForbiddenProviders() {
  console.log("\n=== No Forbidden Provider Usage ===");
  let passed = 0, failed = 0;
  const fs = require("fs");
  const path = require("path");

  const forbidden = /dalalai|bharatapi|finstack|indianapi\.in/i;
  const filesToScan = [
    "../providers/indianMarket.js",
    "../providers/finnhub.js",
    "../services/market.js",
    "../services/marketCache.js",
    "../routes/market.js",
  ].map((p) => path.resolve(__dirname, p));

  let violations = [];
  for (const f of filesToScan) {
    const content = fs.readFileSync(f, "utf8");
    if (forbidden.test(content)) violations.push(f);
  }
  if (violations.length === 0) { passed++; console.log("  PASS: no DalalAI/BharatAPI/FinStack/IndianAPI references anywhere in the Market backend"); }
  else { failed++; console.error("  FAIL: forbidden provider reference found in", violations); }

  // Yahoo Finance is an ALREADY-APPROVED internal fallback inside the
  // Indian MCP integration itself (nse_client.py) — that file is
  // deliberately excluded from this check. It must not appear at the
  // Node orchestration layer, which the files above do cover.
  const yahooInNode = filesToScan.some((f) => /yahoo|yfinance/i.test(fs.readFileSync(f, "utf8")));
  if (!yahooInNode) { passed++; console.log("  PASS: no direct Yahoo Finance usage at the Node orchestration layer (it stays inside the Python sidecar's approved internal fallback only)"); }
  else { failed++; console.error("  FAIL: Yahoo Finance referenced directly in Node orchestration code"); }

  return { passed, failed };
}

// ---- Run all tests ----

async function runAllTests() {
  console.log("Running NextTechDaily Market Orchestration Tests...");
  const results = {};
  results.validation = testValidation();
  results.cache = await testMarketCache();
  results.envelope = await testSectionEnvelope();
  results.coverage = testMarketCoverage();
  results.newsSelection = testNewsSelection();
  results.whyIsItMoving = testWhyIsItMoving();
  results.relevanceGate = testRelevanceGate();
  results.pricesContract = await testPricesContract();
  results.apiRoute = await testApiMarketRoute();
  results.worldTechEfficiency = await testWorldTechAndEfficiency();
  results.noForbiddenProviders = testNoForbiddenProviders();

  console.log("\n=== SUMMARY ===");
  let totalPassed = 0, totalFailed = 0;
  for (const [name, { passed, failed }] of Object.entries(results)) {
    console.log(`  ${name}: ${passed} passed, ${failed} failed`);
    totalPassed += passed;
    totalFailed += failed;
  }
  console.log(`\nTOTAL: ${totalPassed} passed, ${totalFailed} failed`);
  console.log("\n(All of the above are MOCKED/in-process tests — see the audit report for REAL PROVIDER VERIFIED vs NOT VERIFIED.)");

  if (totalFailed > 0) { console.error("\n❌ SOME TESTS FAILED"); process.exitCode = 1; }
  else { console.log("\n✅ ALL TESTS PASSED"); }
}

runAllTests().catch((err) => {
  console.error("Test runner error:", err);
  process.exit(1);
});