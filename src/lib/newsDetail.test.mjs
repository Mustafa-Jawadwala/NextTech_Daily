/**
 * Focused tests for the News Detail content logic: original-article handling
 * and related-story selection. Run with:  node src/lib/newsDetail.test.mjs
 * (Page ORDER is asserted structurally by reading NewsDetails.jsx; there is
 * no DOM/browser here, so rendering itself is NOT exercised.)
 */
import { readFileSync } from "node:fs";
import { buildOriginalArticle } from "./articleBody.js";
import { selectRelatedStories, relatedScore, mergeById, MIN_RELATED_SCORE } from "./relatedStories.js";
import { mapApiArticle } from "./mapApiArticle.js";

let passed = 0, failed = 0;
const assert = (c, m, d) => { if (c) { passed++; console.log(`  PASS: ${m}`); } else { failed++; console.error(`  FAIL: ${m}`, d ?? ""); } };

console.log("\n=== Original article ===");
const long = Array.from({ length: 12 }, (_, i) => `Paragraph ${i} of the real publisher article with enough words to look like genuine reporting.`).join("\n\n");
let r = buildOriginalArticle({ content: long, description: "Paragraph 0 of the real publisher article", aiSummary: "AI TEXT" });
assert(r.status === "full" && r.isFull && r.paragraphs.length === 12, "long untruncated content -> full, real paragraphs preserved", r);
assert(!r.paragraphs.join(" ").includes("AI TEXT"), "AI summary never appears in original article");

r = buildOriginalArticle({ content: "Short snippet of the story about chips… [+2345 chars]", description: "Short snippet of the story about chips" });
assert(r.status === "excerpt" && !r.isFull && !/\[\+/.test(r.paragraphs.join(" ")), "truncated provider snippet -> excerpt, '[+N chars]' tail stripped");

r = buildOriginalArticle({ content: "Same text as the description.", description: "Same text as the description." });
assert(r.status === "excerpt" && r.paragraphs.length === 1, "content identical to description (backend fallback) -> excerpt, not duplicated");

r = buildOriginalArticle({ content: "", description: "", aiSummary: "AI summary only" });
assert(r.status === "none" && r.paragraphs.length === 0, "no publisher text -> 'none'; AI summary is NOT used as a substitute", r);

r = buildOriginalArticle({ content: "", description: "Only a description exists." });
assert(r.status === "excerpt" && r.paragraphs[0] === "Only a description exists.", "description-only -> shown honestly as an excerpt");

console.log("\n=== mapApiArticle exposes real provider text ===");
const m = mapApiArticle({ id: "a1", title: "T", description: "D", content: "C", source: { name: "S" } });
assert(m.content === "C" && m.description === "D", "content/description are mapped through (previously dropped)", m);

console.log("\n=== Related stories ===");
const now = Date.now();
const A = (id, title, extra = {}) => ({ id, title, description: "", category: "ai", url: `https://x.test/${id}`, publishedAt: new Date(now - (extra.age ?? 1) * 3600e3).toISOString(), ...extra });
const cur = A("cur", "NVIDIA unveils new Blackwell AI chip for data centers", { description: "The chipmaker detailed Blackwell accelerators." });

const pool = [
  cur,                                                                                     // same id
  A("dupurl", "Something else entirely", { url: cur.url }),                                  // same URL
  A("duptitle", "NVIDIA unveils new Blackwell AI chip for data centers!", { id: "dt" }),    // same title
  A("r1", "Blackwell demand pushes NVIDIA suppliers to expand", { age: 3 }),
  A("r2", "AMD answers NVIDIA with new data center AI accelerators", { age: 2 }),
  A("r3", "Microsoft buys more NVIDIA Blackwell chips for Azure", { age: 5 }),
  A("r4", "NVIDIA chip supply chain strains data centers", { age: 4 }),
  A("cat", "Local council debates parking rules", { category: "ai", age: 0.1 }),             // same category, unrelated, newest
  A("far", "Cricket final draws record crowd", { category: "sports", age: 0.2 }),
];
let rel = selectRelatedStories(cur, pool);
assert(rel.length === 3, "never more than 3 related stories", rel.map((a) => a.id));
assert(!rel.some((a) => a.id === cur.id || a.url === cur.url || a.title.toLowerCase().startsWith("nvidia unveils new blackwell")), "never links back to the current article (id / URL / identical title excluded)");
assert(!rel.some((a) => a.id === "cat" || a.id === "far"), "unrelated same-category 'latest' story and off-topic story are NOT used as filler", rel.map((a) => a.id));
assert(relatedScore(cur, pool.find((a) => a.id === "cat")) < MIN_RELATED_SCORE, "same category alone scores below the relevance threshold");

rel = selectRelatedStories(cur, [cur, pool[3], pool[7], pool[8]]);
assert(rel.length === 1 && rel[0].id === "r1", "only 1 genuinely related story -> exactly 1 card (no filler)", rel.map((a) => a.id));
assert(selectRelatedStories(cur, [cur, pool[7], pool[8]]).length === 0, "no related stories -> empty (section omitted)");
assert(selectRelatedStories(cur, []).length === 0 && selectRelatedStories(null, pool).length === 0, "empty/invalid input is safe");

const dupes = selectRelatedStories(cur, [pool[3], { ...pool[3], id: "r1b" }]);
assert(dupes.length === 1, "two cards with the same headline are collapsed to one");


console.log("\n=== Related stories: why some articles had none, and the 0/1/2/3 matrix ===");
const mk = (id, title, category, age = 2, description = "") => ({ id, title, description, category, url: `https://x.test/${id}`, publishedAt: new Date(now - age * 3600e3).toISOString() });
// An older "quantum" story that is NOT in the newest-50 feed pool; its peers only exist in its own category's pool.
const quantum = mk("q0", "IBM quantum processor reaches new error-correction milestone", "science");
const feedPool = [mk("f1", "Local council debates parking rules", "politics"), mk("f2", "Cricket final draws record crowd", "sports"), mk("f3", "Fed holds interest rates steady", "business")];
const categoryPool = [
  mk("c1", "Google quantum chip cuts error rates in new experiment", "science", 30),
  mk("c2", "Researchers demonstrate quantum error-correction at scale", "science", 40),
  mk("c3", "Quantum computing startup raises funding for processor design", "science", 50),
  mk("c4", "New telescope images show distant galaxy cluster", "science", 5),
];
assert(selectRelatedStories(quantum, feedPool).length === 0, "BEFORE: feed-only pool has no peers -> zero related (the reported regression)");
const merged = mergeById(feedPool, categoryPool, categoryPool, [quantum]);
assert(merged.length === feedPool.length + categoryPool.length + 1, "mergeById de-duplicates by id", merged.length);
rel = selectRelatedStories(quantum, merged);
assert(rel.length === 3 && rel.every((a) => ["c1", "c2", "c3"].includes(a.id)), "AFTER: category pool supplies 3 genuinely related quantum stories", rel.map((a) => a.id));
assert(!rel.some((a) => a.id === "c4"), "same-category but unrelated story (telescope) is not used as filler");
assert(!rel.some((a) => a.id === quantum.id), "current article never in its own related list");

const count = (n) => selectRelatedStories(quantum, [quantum, ...categoryPool.slice(0, n), categoryPool[3], ...feedPool]).length;
assert(count(0) === 0, "0 relevant -> 0 cards (section hidden)");
assert(count(1) === 1, "1 relevant -> 1 card");
assert(count(2) === 2, "2 relevant -> 2 cards");
assert(count(3) === 3, "3 relevant -> 3 cards");
assert(selectRelatedStories(quantum, [quantum, ...categoryPool.slice(0, 3), mk("c5", "Quantum networking test links two labs", "science", 3), mk("c6", "Quantum sensors detect tiny magnetic shifts", "science", 4)]).length === 3, "5 relevant -> still capped at 3");

// limited-matching article: only one weak keyword in common with a same-category story
const thin = mk("t0", "Startup unveils compact desalination membrane", "science");
assert(selectRelatedStories(thin, [thin, mk("t1", "New telescope images show distant galaxy cluster", "science")]).length === 0, "limited matching: unrelated same-category story is not forced in");
assert(selectRelatedStories(thin, [thin, mk("t2", "Desalination membrane startup closes funding round", "science")]).length === 1, "limited matching: one real peer -> one card");

console.log("\n=== Wiring + action layout (static checks) ===");
const page = readFileSync(new URL("../pages/NewsDetails.jsx", import.meta.url), "utf8");
assert(/useRelatedCandidates\(article\?\.category\)/.test(page) && /mergeById\(articles, categoryPool\)/.test(page), "detail page merges feed pool with same-category pool");
const hook = readFileSync(new URL("../hooks/useRelatedCandidates.js", import.meta.url), "utf8");
assert(/\/api\/news\?category=/.test(hook) && /limit=/.test(hook), "uses the existing paged /api/news?category=&limit= endpoint (no backend change)");
const css = readFileSync(new URL("../styles/pages/news-details.css", import.meta.url), "utf8");
assert(/\.related-grid \.news-card__footer \{[^}]*display: grid;[^}]*"share simple"[^}]*"read\s+read"/s.test(css), "Related card footer: row 1 = Share + Explain Simply, row 2 = Read More spanning both columns");
assert(/grid-template-columns: auto minmax\(0, 1fr\)/.test(css), "grid tracks use minmax(0,1fr) so nothing can overflow the card");

console.log("\n=== Page structure (static check of NewsDetails.jsx) ===");
const src = readFileSync(new URL("../pages/NewsDetails.jsx", import.meta.url), "utf8");
const idx = (needle) => src.indexOf(needle);
const order = [idx('className="article-cover"'), idx('aria-label="AI briefing"'), idx('aria-label="Original article"'), idx('className="related-section"')];
assert(order.every((i) => i > -1) && order.every((v, i) => i === 0 || v > order[i - 1]), "JSX order: cover -> AI briefing -> original article -> related stories", order);
assert(idx("{related.length > 0 && (") > idx('aria-label="Original article"'), "Related Stories only rendered when there are related stories (no empty filler)");
assert(!/aiSummary/.test(src.slice(idx('aria-label="Original article"'), idx('className="related-section"'))), "original-article section never references AI fields");
assert(idx('className="ask-ai-inline') > idx('aria-label="Original article"') && idx('className="ask-ai-inline') < idx('className="related-section"'), "existing Ask-AI widget kept (now below the original article, above related stories)");
assert(/aiMode === "simple"/.test(src) && /Explain Like I'm 15/.test(src) && /AI Summary/.test(src), "AI Summary / Explain Like I'm 15 toggle still present");
assert(/NewsCard article=\{a\} compact/.test(src), "related cards reuse the existing NewsCard");

console.log(`\nTOTAL: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
