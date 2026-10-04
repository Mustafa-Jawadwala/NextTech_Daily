/**
 * Isolation tests: the AI Assistant's Groq integration and the news-enrichment
 * Groq provider must be two fully independent systems, and neither Groq key may
 * ever reach the frontend.
 *
 * Pure source/filesystem inspection — runs no network calls.
 * Run with: node server/tests/assistant-isolation.test.js
 */

const fs = require("fs");
const path = require("path");

let passed = 0, failed = 0;
function assert(cond, msg) {
  if (cond) { passed++; console.log(`  PASS: ${msg}`); }
  else { failed++; console.error(`  FAIL: ${msg}`); }
}

const servicesDir = path.resolve(__dirname, "..", "services");
const read = (p) => fs.readFileSync(p, "utf8");

const assistantCode = read(path.resolve(servicesDir, "assistant.js"));
const groqNewsCode = read(path.resolve(servicesDir, "groqNewsEnrichment.js"));
const geminiCode = read(path.resolve(servicesDir, "gemini.js"));

console.log("Running NextTechDaily Assistant/News Groq Isolation Tests...\n");

// === K. Assistant uses ONLY its own Groq config ===
console.log("=== K. AI Assistant config is unchanged & isolated ===");
assert(/process\.env\.GROQ_API_KEY/.test(assistantCode), "assistant.js reads GROQ_API_KEY");
assert(/process\.env\.GROQ_MODEL/.test(assistantCode), "assistant.js reads GROQ_MODEL");
assert(!/GROQ_NEWS_API_KEY/.test(assistantCode), "assistant.js does NOT read GROQ_NEWS_API_KEY");
assert(!/GROQ_NEWS_MODEL/.test(assistantCode), "assistant.js does NOT read GROQ_NEWS_MODEL");
assert(!/groqNewsEnrichment/.test(assistantCode), "assistant.js does NOT import the news-enrichment service");

// === News enrichment uses ONLY its own Groq config ===
console.log("\n=== News enrichment config is isolated ===");
assert(/process\.env\.GROQ_NEWS_API_KEY/.test(groqNewsCode), "groqNewsEnrichment.js reads GROQ_NEWS_API_KEY");
assert(/process\.env\.GROQ_NEWS_MODEL/.test(groqNewsCode), "groqNewsEnrichment.js reads GROQ_NEWS_MODEL");
assert(!/process\.env\.GROQ_API_KEY/.test(groqNewsCode), "groqNewsEnrichment.js does NOT read the assistant's GROQ_API_KEY");
assert(!/process\.env\.GROQ_MODEL\b/.test(groqNewsCode), "groqNewsEnrichment.js does NOT read the assistant's GROQ_MODEL");
assert(!/require\(["'].*assistant["']\)/.test(groqNewsCode), "groqNewsEnrichment.js does NOT import the assistant");

// Changing one model env can't affect the other: each reads a DISTINCT var.
assert(
  /GROQ_MODEL/.test(assistantCode) && /GROQ_NEWS_MODEL/.test(groqNewsCode) &&
  !/GROQ_NEWS_MODEL/.test(assistantCode) && !/process\.env\.GROQ_MODEL\b/.test(groqNewsCode),
  "GROQ_MODEL (assistant) and GROQ_NEWS_MODEL (news) are independent — neither can change the other"
);

// === M. News enrichment preserves the existing enrichment schema ===
console.log("\n=== M. Schema compatibility ===");
const geminiCats = geminiCode.match(/const CATEGORY_IDS = (\[[\s\S]*?\])/);
const groqCats = groqNewsCode.match(/const CATEGORY_IDS = (\[[\s\S]*?\])/);
assert(
  geminiCats && groqCats && geminiCats[1].replace(/\s/g, "") === groqCats[1].replace(/\s/g, ""),
  "news Groq uses the SAME CATEGORY_IDS contract as Gemini"
);
for (const field of ["category", "summary", "simpleExplanation", "sentiment", "whyItMatters", "whatsConnected", "marketImpact", "aiFactCheck"]) {
  assert(new RegExp(field).test(groqNewsCode), `news Groq produces the '${field}' field`);
}

// === L. Neither Groq key is ever exposed to the frontend (src/) ===
console.log("\n=== L. No Groq secret reaches the frontend ===");
const srcDir = path.resolve(__dirname, "..", "..", "src");
const forbidden = ["GROQ_NEWS_API_KEY", "GROQ_API_KEY", "GROQ_NEWS_MODEL", "api.groq.com"];
const offenders = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { walk(full); continue; }
    if (!/\.(jsx?|tsx?|css|html|json)$/.test(entry.name)) continue;
    const content = read(full);
    for (const token of forbidden) {
      if (content.includes(token)) offenders.push(`${path.relative(srcDir, full)} contains "${token}"`);
    }
  }
}
if (fs.existsSync(srcDir)) walk(srcDir);
assert(offenders.length === 0, `frontend src/ never references a Groq key/endpoint${offenders.length ? " — found: " + offenders.join("; ") : ""}`);

console.log("\n" + "=".repeat(60));
console.log(`RESULTS: ${passed}/${passed + failed} passed, ${failed} failed`);
if (failed > 0) { console.error("❌ SOME TESTS FAILED"); process.exit(1); }
console.log("✅ ALL ASSISTANT/NEWS ISOLATION TESTS PASSED");
