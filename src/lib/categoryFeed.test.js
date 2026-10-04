/**
 * Category integrity / counts / Tech & AI feed — repository-level tests.
 *
 * These run against a tiny IN-MEMORY stand-in for the MongoDB collection that
 * implements just the operators the repository uses (exact match, $in,
 * $type, $group/$sum, sort, limit). It proves the repository LOGIC. It is NOT
 * a substitute for real-data verification — see server/tests/pagination.test.js
 * for the live-MongoDB acceptance test (skipped when MONGODB_URI is unset).
 *
 * Run with: node server/tests/categoryFeed.test.js
 */
const path = require("path");

const DOCS = [
  { id: "a1", category: "ai", title: "AI one", publishedAt: "2026-10-04T10:00:00Z" },
  { id: "a2", category: "ai", title: "AI two", publishedAt: "2026-10-04T09:00:00Z" },
  { id: "t1", category: "tech", title: "Tech one", publishedAt: "2026-10-04T08:00:00Z" },
  { id: "w1", category: "world", title: "World one", publishedAt: "2026-10-04T07:00:00Z" },
  { id: "s1", category: "sports", title: "Cricket final", publishedAt: "2026-10-04T06:00:00Z" },
  { id: "b1", category: "business", title: "Markets", publishedAt: "2026-10-04T05:00:00Z" },
  { id: "n1", category: null, enrichmentFailed: true, title: "Unclassified India story", publishedAt: "2026-10-04T04:00:00Z" },
  { id: "n2", title: "No category field at all", publishedAt: "2026-10-04T03:00:00Z" },
];

const matches = (doc, filter) =>
  Object.entries(filter).every(([k, cond]) => {
    if (k === "$or") return true; // cursor / search clauses not exercised here
    if (cond && typeof cond === "object" && Array.isArray(cond.$in)) return cond.$in.includes(doc[k]);
    return doc[k] === cond;
  });

const fakeCollection = {
  find(filter = {}) {
    let rows = DOCS.filter((d) => matches(d, filter));
    const cur = {
      sort: () => { rows = [...rows].sort((a, b) => (a.publishedAt < b.publishedAt ? 1 : -1)); return cur; },
      limit: (n) => { rows = rows.slice(0, n); return cur; },
      toArray: async () => rows.map((r) => ({ ...r })),
    };
    return cur;
  },
  aggregate(pipeline) {
    return {
      toArray: async () => {
        let rows = [...DOCS];
        for (const stage of pipeline) {
          if (stage.$match) rows = rows.filter((d) => Object.entries(stage.$match).every(([k, c]) => (c.$type === "string" ? typeof d[k] === "string" : d[k] === c)));
          if (stage.$group) {
            const g = new Map();
            rows.forEach((d) => g.set(d.category, (g.get(d.category) || 0) + 1));
            rows = [...g.entries()].map(([_id, count]) => ({ _id, count }));
          }
          if (stage.$sort) rows = rows.sort((a, b) => (a._id < b._id ? -1 : 1));
        }
        return rows;
      },
    };
  },
};

// Stub the db module BEFORE the repository loads it.
const mongoPath = require.resolve("../db/mongodb");
require.cache[mongoPath] = { id: mongoPath, filename: mongoPath, loaded: true, exports: { getDb: async () => ({ collection: () => fakeCollection }) } };
const repo = require("../db/articleRepository");

let passed = 0, failed = 0;
const check = (c, m, d) => { if (c) { passed++; console.log(`  PASS: ${m}`); } else { failed++; console.error(`  FAIL: ${m}`, d ?? ""); } };

(async () => {
  console.log("\n=== categoryCondition ===");
  check(repo.categoryCondition("world") === "world", "single id -> exact match (unchanged behaviour)");
  check(JSON.stringify(repo.categoryCondition("ai,tech")) === JSON.stringify({ $in: ["ai", "tech"] }), "'ai,tech' -> $in over exactly those two");
  check(JSON.stringify(repo.categoryCondition(" ai , tech ,")) === JSON.stringify({ $in: ["ai", "tech"] }), "whitespace / empty items ignored");
  check(repo.categoryCondition("all") === null && repo.categoryCondition("") === null && repo.categoryCondition(undefined) === null, "'all' / empty -> no category filter");

  console.log("\n=== Category feeds contain ONLY their category ===");
  for (const cat of ["ai", "tech", "world", "sports", "business"]) {
    const page = await repo.getArticlesPage({ limit: 50, category: cat });
    check(page.results.length > 0 && page.results.every((a) => a.category === cat), `category=${cat}: every returned article has category '${cat}'`, page.results.map((a) => a.category));
  }
  const world = await repo.getArticlesPage({ limit: 50, category: "world" });
  check(!world.results.some((a) => a.id === "n1" || a.id === "n2"), "uncategorized (null / missing) stories do NOT appear in World");
  check(world.results.map((a) => a.id).join() === "w1", "World contains only the story actually classified 'world'");

  console.log("\n=== Tech & AI feed = ai + tech only ===");
  const techAi = await repo.getArticlesPage({ limit: 50, category: "ai,tech" });
  check(techAi.results.length === 3 && techAi.results.every((a) => a.category === "ai" || a.category === "tech"), "every Tech & AI article is ai or tech", techAi.results.map((a) => a.category));
  check(!techAi.results.some((a) => ["sports", "world", "business", null, undefined].includes(a.category)), "no sports / world / business / uncategorized story leaks in (e.g. 'Cricket final' from a tech publisher)");
  check(techAi.results.map((a) => a.id).join() === "a1,a2,t1", "newest-first order preserved across both categories");
  const search = await repo.searchArticles({ category: "ai,tech", limit: 50 });
  check(search.length === 3 && search.every((a) => ["ai", "tech"].includes(a.category)), "search path honours the same multi-category filter");

  console.log("\n=== Category counts ===");
  const counts = await repo.countArticlesByCategory();
  const byCat = Object.fromEntries(counts.map((c) => [c.category, c.count]));
  check(byCat.ai === 2 && byCat.tech === 1 && byCat.world === 1 && byCat.sports === 1 && byCat.business === 1, "per-category totals match the stored data", byCat);
  check(!("null" in byCat) && !("undefined" in byCat) && counts.every((c) => typeof c.category === "string"), "uncategorized stories are not counted under any category");
  for (const c of counts) {
    const feed = await repo.getArticlesPage({ limit: 100, category: c.category });
    check(feed.results.length === c.count, `count for '${c.category}' (${c.count}) equals the number of articles its feed returns (${feed.results.length})`);
  }
  const techAiTotal = (byCat.ai || 0) + (byCat.tech || 0);
  check(techAiTotal === techAi.results.length, "Tech & AI total (ai + tech counts) equals the Tech & AI feed size");

  console.log(`\nTOTAL: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
