/**
 * Category integrity / counts / navigation / Tech & AI feed — frontend tests.
 * Run with:  node src/lib/categoryFeed.test.mjs
 * Pure helpers are executed; page structure is asserted by reading the source
 * (no DOM/browser here, so rendering itself is NOT exercised).
 */
import { readFileSync } from "node:fs";
import {
  TECH_AI_CATEGORIES, categoryTitle, categorySubtitle, isKnownCategory, onlyCategories, totalFor,
} from "./categoryFeed.js";
import { mapApiArticle } from "./mapApiArticle.js";

let passed = 0, failed = 0;
const assert = (c, m, d) => { if (c) { passed++; console.log(`  PASS: ${m}`); } else { failed++; console.error(`  FAIL: ${m}`, d ?? ""); } };
const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");

console.log("\n=== Category integrity (stored category is authoritative) ===");
assert(mapApiArticle({ id: "x", title: "T", category: "sports", source: { name: "S", country: "IN" } }).category === "sports", "stored category passes through untouched (source country 'IN' does not change it)");
assert(mapApiArticle({ id: "x", title: "T", category: null, source: { name: "S", country: "IN" } }).category === "uncategorized", "category null (AI enrichment failed) stays 'uncategorized' — NOT relabelled 'world'");
assert(mapApiArticle({ id: "x", title: "T", source: { name: "S" } }).category === "uncategorized", "missing category -> 'uncategorized', not 'world'");
assert(!/\|\|\s*"world"/.test(read("./mapApiArticle.js")), "mapApiArticle has no 'world' default any more");

const A = (id, category) => ({ id, category, title: id });
const mixed = [A("a", "ai"), A("t", "tech"), A("w", "world"), A("s", "sports"), A("u", "uncategorized"), A("a", "ai")];
assert(onlyCategories(mixed, ["world"]).map((x) => x.id).join() === "w", "category feed guard keeps only that category (no uncategorized, no others)");
assert(onlyCategories(mixed, TECH_AI_CATEGORIES).map((x) => x.id).join() === "a,t", "Tech & AI guard keeps only ai + tech, and drops the duplicate 'a'");
assert(onlyCategories(null, ["ai"]).length === 0, "null input is safe");

console.log("\n=== Tech & AI feed uses the existing taxonomy ===");
assert(JSON.stringify(TECH_AI_CATEGORIES) === JSON.stringify(["ai", "tech"]), "feed = exactly the existing 'ai' and 'tech' categories");
const gn = read("../pages/GlobalNews.jsx");
assert(/TECH_AI_CATEGORIES/.test(gn) && /Tech & AI News/.test(gn) && /Technology and artificial intelligence news from around the world\./.test(gn), "Global News page is Tech & AI News with the requested subtitle");
assert(!/CountryTabs|activeCountry|useNewsFeed|COUNTRIES/.test(gn), "country selector and country filtering are gone from the page");
assert(!/\.includes\(["']ai["']\)|title\.includes|toLowerCase\(\)\.includes/.test(gn + read("../components/CategoryFeedView.jsx") + read("./categoryFeed.js")), "no title/keyword matching — classification is the stored category");
assert(/Tech & AI News/.test(read("../components/Sidebar.jsx")) && /Tech & AI News/.test(read("../components/Footer.jsx")) && /Tech & AI News/.test(read("../components/AppFooter.jsx")), "visible nav/footer labels renamed from 'Global News'");

console.log("\n=== Category navigation: opens directly into the category feed ===");
const cats = read("../pages/Categories.jsx");
assert(/\/categories\/\$\{cat\.id\}/.test(cats) && !/dashboard\?category/.test(cats), "category tiles link to /categories/:id, not the hero Dashboard");
assert(/path="\/categories\/:id"/.test(read("../App.jsx")), "route /categories/:id exists");
const view = read("../components/CategoryFeedView.jsx");
assert(!/LeadStory|lead-hero|DiscoveryGrid|selectFrontPage|useNewsFeed|MarketPulse/.test(view), "category feed has no hero / lead story / discovery / global snapshot above it");
assert(view.indexOf("className=\"masthead\"") < view.indexOf("<NewsCard") && /usePaginatedNews/.test(view) && /Load more stories/.test(view), "header -> cards -> Load more (pagination kept)");
assert(/NewsCard article=\{article\}/.test(view), "reuses the existing NewsCard (Read More / Share / Explain Simply / bookmark)");
assert(categoryTitle("ai") === "AI News" && categorySubtitle("ai") === "Latest AI stories", "AI -> 'AI News' / 'Latest AI stories'");
assert(categoryTitle("tech") === "Technology News" && categorySubtitle("tech") === "Latest technology stories", "Technology -> 'Technology News' / 'Latest technology stories'");
assert(isKnownCategory("ai") && !isKnownCategory("nope"), "unknown category ids are rejected (not-found state)");
assert(/startsWith\("\/categories\/"\)/.test(read("../components/Sidebar.jsx")), "sidebar keeps 'Categories' active on /categories/:id");

console.log("\n=== Category counts ===");
assert(totalFor({ ai: 330, tech: 631 }, ["ai"]) === 330, "single category total comes from the API count map");
assert(totalFor({ ai: 330, tech: 631 }, TECH_AI_CATEGORIES) === 961, "Tech & AI total = ai + tech only");
assert(totalFor({ ai: 2 }, ["world"]) === 0, "a category with no stored articles is a real 0");
assert(totalFor({}, ["ai"], false) === null, "counts unavailable -> null (never a guessed 0)");
assert(/useCategoryCounts/.test(cats) && !/useNewsFeed|articles\.filter/.test(cats), "Categories page uses the real /api/categories totals, not the 50-item feed");
assert(/ready \?/.test(cats), "tiles show '—' until the real counts have loaded");
assert(/\/api\/categories/.test(read("../hooks/useCategoryCounts.js")), "counts hook reads /api/categories");
assert(/total\b/.test(view) && /loaded/.test(view), "feed distinguishes total available (header) from stories loaded (footer)");

console.log(`\nTOTAL: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
