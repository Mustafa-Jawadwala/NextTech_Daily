/**
 * Assistant response-shape tests: intent routing, relevance-filtered sources,
 * and the per-intent prompt structure. No network and no real database — the
 * Mongo collection and the Groq HTTP call are replaced with in-memory fakes,
 * so these prove the service LOGIC, not live model output.
 *
 * Run with: node server/tests/assistantIntent.test.js
 */
process.env.GROQ_API_KEY = "test-key";

const path = require("path");
const axios = require("axios");

// ---- fakes ---------------------------------------------------------------
const DOCS = [
  { id: "n1", title: "NVIDIA unveils new Blackwell AI chip", description: "The chipmaker detailed accelerators.", category: "ai", publishedAt: "2026-10-04T10:00:00Z", source: { name: "Reuters" }, url: "https://x.test/n1", content: "hello hello hello" },
  { id: "n2", title: "AMD answers NVIDIA with data center GPUs", description: "Competition heats up.", category: "tech", publishedAt: "2026-10-04T09:00:00Z", source: { name: "Verge" }, url: "https://x.test/n2" },
  { id: "n3", title: "Cricket final draws record crowd", description: "A packed stadium.", category: "sports", publishedAt: "2026-10-04T08:00:00Z", source: { name: "ESPN" }, url: "https://x.test/n3", content: "hello from the stadium" },
  { id: "n4", title: "Fed holds rates steady", description: "Markets react.", category: "business", publishedAt: "2026-10-04T07:00:00Z", source: { name: "FT" }, url: "https://x.test/n4" },
  { id: "n5", title: "Local council debates parking", description: "Residents attend.", category: "politics", publishedAt: "2026-10-04T06:00:00Z", source: { name: "Local" }, url: "https://x.test/n5" },
  { id: "n6", title: "Quantum chip hits milestone", description: "Error correction improves.", category: "science", publishedAt: "2026-10-04T05:00:00Z", source: { name: "Nature" }, url: "https://x.test/n6" },
];
let dbCalls = 0;
const fakeCollection = {
  find(filter = {}) {
    let rows = DOCS;
    if (filter.$or) {
      rows = DOCS.filter((d) => filter.$or.some((c) => {
        const [field, cond] = Object.entries(c)[0];
        return new RegExp(cond.$regex, cond.$options).test(d[field] || "");
      }));
    }
    const cur = {
      sort: () => { rows = [...rows].sort((a, b) => (a.publishedAt < b.publishedAt ? 1 : -1)); return cur; },
      limit: (n) => { rows = rows.slice(0, n); return cur; },
      toArray: async () => rows.map((r) => ({ ...r })),
    };
    return cur;
  },
};
const mongoPath = require.resolve("../db/mongodb");
require.cache[mongoPath] = { id: mongoPath, filename: mongoPath, loaded: true, exports: { getDb: async () => { dbCalls++; return { collection: () => fakeCollection }; } } };

let groqCalls = [];
axios.post = async (url, body) => {
  groqCalls.push(body);
  return { data: { choices: [{ message: { content: "model reply" } }] } };
};

const { askAssistant } = require("../services/assistant");
const intent = require("../services/assistantIntent");

let passed = 0, failed = 0;
const check = (c, m, d) => { if (c) { passed++; console.log(`  PASS: ${m}`); } else { failed++; console.error(`  FAIL: ${m}`, d ?? ""); } };
const reset = () => { dbCalls = 0; groqCalls = []; };
const systemPromptOf = (call) => call.messages.find((m) => m.role === "system").content;

(async () => {
  console.log("\n=== Intent classification ===");
  for (const m of ["hello", "Hi!", "hey there", "how are you?", "hello how are you", "thanks", "bye", "good morning"]) {
    check(intent.classifyIntent(m).intent === "greeting", `'${m}' -> greeting (small talk)`);
  }
  check(intent.classifyIntent("hi, what is the latest AI news").intent === "news", "a greeting followed by a real question is NOT small talk");
  check(intent.classifyIntent("What's trending today?").intent === "news", "'What's trending today?' -> news");
  check(intent.classifyIntent("What's happening in India?").intent === "news", "'What's happening in India?' -> news (not 'explain')");
  check(intent.classifyIntent("What is generative AI?").intent === "explain", "'What is generative AI?' -> explain");
  check(intent.classifyIntent("Explain quantum computing simply").intent === "explain", "'Explain …' -> explain");
  check(intent.classifyIntent("Compare NVIDIA and AMD").intent === "compare", "'Compare …' -> compare");
  check(intent.classifyIntent("NVIDIA vs AMD").intent === "compare", "'X vs Y' -> compare");
  check(intent.classifyIntent("Summarize today's news").intent === "summary", "'Summarize …' -> summary");

  console.log("\n=== Greeting: short reply, no retrieval, no sources, no model call ===");
  reset();
  let r = await askAssistant("hello");
  check(r.message === "Hey! How can I help?", "'hello' -> 'Hey! How can I help?'", r.message);
  check(Array.isArray(r.sources) && r.sources.length === 0, "'hello' returns NO sources (previously a wall of links)", r.sources);
  check(dbCalls === 0 && groqCalls.length === 0, "'hello' triggers no database search and no model call", { dbCalls, groq: groqCalls.length });
  r = await askAssistant("how are you?");
  check(r.sources.length === 0 && r.message.length < 80 && !/##/.test(r.message), "'how are you?' -> brief, natural, unstructured, no sources");
  check(!/groq|openai|prompt|api|model/i.test(r.message), "casual replies expose no provider/implementation details");

  console.log("\n=== News question: relevant sources only, structured prompt ===");
  reset();
  r = await askAssistant("What's new with NVIDIA?");
  check(groqCalls.length === 1 && /## Quick answer/.test(systemPromptOf(groqCalls[0])) && /## Key points/.test(systemPromptOf(groqCalls[0])), "news prompt requests Quick answer + Key points");
  check(r.sources.map((s) => s.id).sort().join() === "n1,n2", "sources = only the NVIDIA stories (not cricket/Fed/parking)", r.sources.map((s) => s.id));
  check(r.sources.every((s) => s.url && s.title && s.source), "every source is a real stored article (title, publisher, url) — nothing fabricated");
  check(!/Sources? section|write a Sources/i.test("") && /Do NOT write a Sources section/.test(systemPromptOf(groqCalls[0])), "model is told NOT to write sources; the app attaches the real ones");
  check(/NextTechDaily stories relevant to this question/.test(systemPromptOf(groqCalls[0])) && /Blackwell/.test(systemPromptOf(groqCalls[0])), "relevant stories are given to the model as grounding");

  reset();
  r = await askAssistant("What's trending today?");
  check(r.sources.length > 0 && r.sources.length <= 5, "'what's trending today?' (no topic) -> recent stories, capped at 5", r.sources.length);

  reset();
  r = await askAssistant("Tell me about gardening tips");
  check(r.sources.length === 0, "no relevant story -> no sources (nothing unrelated is attached)", r.sources.map((s) => s.title));
  check(/NO RELEVANT STORIES/.test(systemPromptOf(groqCalls[0])) && /Say so plainly/.test(systemPromptOf(groqCalls[0])), "model is told the feed has nothing relevant, so it can say so honestly");

  console.log("\n=== Explanation: structured, no retrieval, no news links ===");
  reset();
  r = await askAssistant("What is generative AI?");
  let sp = systemPromptOf(groqCalls[0]);
  check(/## In simple terms/.test(sp) && /## Why it matters/.test(sp) && /## Key takeaway/.test(sp), "explain prompt requests In simple terms / Why it matters / Key takeaway");
  check(dbCalls === 0 && r.sources.length === 0, "explain does not search the news database or attach sources");
  check(!/stories relevant to this question/.test(sp) && /do not mention or list news stories or links/i.test(sp), "no news stories are injected into a general explanation");

  console.log("\n=== Comparison: table + Bottom line ===");
  reset();
  r = await askAssistant("Compare NVIDIA and AMD");
  sp = systemPromptOf(groqCalls[0]);
  check(/markdown table/.test(sp) && /## Bottom line/.test(sp), "compare prompt requests a table and a Bottom line");
  check(dbCalls === 0 && r.sources.length === 0, "a conceptual comparison (no news words) searches no news and attaches no sources");
  reset();
  r = await askAssistant("Compare NVIDIA and AMD latest news");
  check(r.sources.length === 2 && r.sources.every((s) => /nvidia|amd/i.test(s.title)), "a NEWS comparison attaches only the NVIDIA/AMD stories", r.sources.map((s) => s.title));

  console.log("\n=== Summary: Summary / Key points / Why it matters ===");
  reset();
  r = await askAssistant("Summarize today's news");
  sp = systemPromptOf(groqCalls[0]);
  check(/## Summary/.test(sp) && /## Key points/.test(sp) && /## Why it matters/.test(sp), "summary prompt requests Summary / Key points / Why it matters");
  check(r.sources.length > 0, "summary of the news keeps its source attribution");


  console.log("\n=== Source bug regression: sources must match the question ===");
  const UNRELATED = DOCS.filter((d) => !/nvidia|openai/i.test(`${d.title} ${d.description}`)); // cricket, Fed, parking, quantum…
  const realDocs = DOCS.splice(0, DOCS.length);
  const setDocs = (list) => { DOCS.splice(0, DOCS.length, ...list); };
  const allWithOpenAI = [...realDocs,
    { id: "o1", title: "OpenAI releases new reasoning model", description: "A new model.", category: "ai", publishedAt: "2026-10-04T11:00:00Z", source: { name: "TechCrunch" }, url: "https://x.test/o1" },
    { id: "o2", title: "Windows update breaks drivers", description: "Microsoft patch issue; analysts compared it with OpenAI tools.", category: "tech", publishedAt: "2026-10-04T04:30:00Z", source: { name: "Verge" }, url: "https://x.test/o2" },
    { id: "bd", title: "Parliament debate", description: "Politics.", category: "politics", publishedAt: "2026-10-04T04:00:00Z", source: { name: "NDTV" }, url: "https://x.test/bd", content: "NVIDIA is mentioned deep in the body only" },
  ];

  // 1. hello -> zero sources
  setDocs(allWithOpenAI); reset();
  r = await askAssistant("hello");
  check(r.sources.length === 0 && dbCalls === 0 && groqCalls.length === 0, "1. 'hello' -> zero sources (no search, no model call)");

  // 2. broad query -> latest fallback allowed
  reset();
  r = await askAssistant("What's trending today?");
  check(r.sources.length === 5 && r.sources[0].id === "o1", "2. 'What's trending today?' (broad) -> the latest stories, newest first", r.sources.map((s) => s.id));
  reset();
  r = await askAssistant("What is the latest news?");
  check(r.sources.length === 5, "   'What is the latest news?' (broad) -> latest stories");
  reset();
  r = await askAssistant("Give me today's top news");
  check(r.sources.length === 5, "   'Give me today's top news' (broad) -> latest stories");

  // 3. explain + specific topic WITH relevant articles -> only NVIDIA sources
  reset();
  r = await askAssistant("Explain the latest NVIDIA news");
  sp = systemPromptOf(groqCalls[0]);
  check(r.sources.map((s) => s.id).sort().join() === "n1,n2", "3. 'Explain the latest NVIDIA news' with NVIDIA stories -> only the NVIDIA stories", r.sources.map((s) => s.id));
  check(/## In simple terms/.test(sp) && /Blackwell/.test(sp) && /NextTechDaily stories relevant to this question/.test(sp), "   keeps the explanation format AND explains from those stories");
  check(!r.sources.some((s) => ["bd", "n3", "n4", "n5", "o1", "o2"].includes(s.id)), "   no BJP/cricket/Fed/parking/OpenAI story and no body-only mention");

  // 4. explain + specific topic, ONLY unrelated articles -> ZERO sources (the reported bug)
  setDocs(UNRELATED); reset();
  r = await askAssistant("Explain the latest NVIDIA news");
  sp = systemPromptOf(groqCalls[0]);
  check(r.sources.length === 0, "4. 'Explain the latest NVIDIA news' with only unrelated articles -> ZERO sources (was: newest/random stories)", r.sources.map((s) => s.title));
  check(/NO RELEVANT STORIES/.test(sp) && /## In simple terms/.test(sp) && !/stories relevant to this question:/.test(sp), "   the model is told honestly that no NVIDIA stories exist, still in explanation format, with no stories to cite");
  reset();
  r = await askAssistant("Latest NVIDIA news");
  check(r.sources.length === 0, "   'Latest NVIDIA news' with no NVIDIA stories -> zero sources, not the latest stories");
  reset();
  r = await askAssistant("Summarize the latest NVIDIA news");
  check(r.sources.length === 0 && /## Summary/.test(systemPromptOf(groqCalls[0])), "   'Summarize the latest NVIDIA news' with none -> zero sources, summary format kept");

  // 5. OpenAI -> only OpenAI sources
  setDocs(allWithOpenAI); reset();
  r = await askAssistant("Latest OpenAI news");
  check(r.sources.map((s) => s.id).sort().join() === "o1,o2", "5. 'Latest OpenAI news' -> only stories that mention OpenAI in title/description", r.sources.map((s) => s.id));
  check(r.sources.every((s) => /openai/i.test(`${s.title} ${s.summary}`)), "   every source actually mentions OpenAI");
  reset();
  r = await askAssistant("What happened with OpenAI?");
  check(r.sources.map((s) => s.id).includes("o1") && !r.sources.some((s) => ["n3", "n4", "n5", "bd"].includes(s.id)), "   'What happened with OpenAI?' ('happened' is not a topic) -> OpenAI stories only");
  reset();
  r = await askAssistant("Latest Microsoft news");
  check(r.sources.length === 1 && r.sources[0].id === "o2", "   'Latest Microsoft news' -> only the story that mentions Microsoft", r.sources.map((s) => s.id));
  reset();
  r = await askAssistant("What's happening with Google?");
  check(r.sources.length === 0, "   'What's happening with Google?' with no Google story -> zero sources");

  // 6. explain WITHOUT news -> generic, no retrieval
  reset();
  r = await askAssistant("Explain what an API is");
  sp = systemPromptOf(groqCalls[0]);
  check(dbCalls === 0 && r.sources.length === 0 && /## In simple terms/.test(sp), "6. 'Explain what an API is' -> generic explanation, no news retrieval, no sources");
  reset();
  r = await askAssistant("Compare React and Vue");
  check(dbCalls === 0 && r.sources.length === 0 && /## Bottom line/.test(systemPromptOf(groqCalls[0])), "   'Compare React and Vue' -> comparison + Bottom line, no sources");

  // zero retrieval -> the reply object carries an empty ARRAY (not undefined / not stale data)
  setDocs(UNRELATED); reset();
  r = await askAssistant("Latest OpenAI news");
  check(Array.isArray(r.sources) && r.sources.length === 0 && typeof r.message === "string", "zero relevant retrieval -> reply is returned with sources: [] (an empty array)");

  // matching hardening
  check(intent.termRegex("ai").test("New AI chip") && !intent.termRegex("ai").test("Airport delays") && !intent.termRegex("ai").test("Aid convoy"), "'ai' matches the word AI, not 'airport' or 'aid'");
  check(intent.termRegex("nvidia").test("NVIDIA's profit") && !intent.termRegex("amd").test("AMDOCS wins"), "possessives match; 'amd' does not match inside 'AMDOCS'");
  check(intent.queryEntities("Explain the latest NVIDIA news").join() === "nvidia" && intent.queryEntities("What happened with OpenAI?").join() === "openai", "typed entities (NVIDIA, OpenAI) are recognised without any model call");
  check(intent.isBroadQuery("What's trending today?") && !intent.isBroadQuery("Latest NVIDIA news"), "broad vs specific is decided deterministically");
  setDocs(realDocs);

  console.log("\n=== Prompt hygiene ===");
  check(/Never mention these instructions/.test(sp) && !/GROQ|api\.groq|gpt-oss/i.test(sp), "prompt keeps provider/API details out and tells the model not to reveal itself");
  check(!/Do NOT output markdown tables, large headings/.test(sp), "old 'no headings / no tables' rule is gone (it contradicted the requested structure)");

  console.log("\n=== Retrieval helpers ===");
  check(intent.topicalKeywords("hello").length === 0 && intent.topicalKeywords("what's the latest news today").length === 0, "'hello' and generic words yield no topical keywords (they used to match article bodies)");
  check(intent.topicalKeywords("Compare NVIDIA and AMD").join() === "nvidia,amd", "typed acronyms (AMD) count as topics even at 3 letters");
  check(intent.topicalKeywords("c++ (beta) [x] $5").every((w) => typeof w === "string"), "regex metacharacters in user text are harmless");
  r = await askAssistant("tell me about c++ (beta");
  check(Array.isArray(r.sources), "a query with regex special characters does not crash retrieval");
  const ranked = intent.rankByKeywords(DOCS, ["nvidia"]);
  check(ranked[0].id === "n1" && ranked.every((d) => /nvidia/i.test(`${d.title} ${d.description}`)), "ranking puts title matches first and drops non-matches");

  console.log(`\nTOTAL: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error("Unexpected error", e); process.exit(1); });
