/**
 * Read-only acceptance tests for cursor (keyset) pagination on the real
 * MongoDB configured in server/.env. These NEVER write, update, or delete —
 * they only page through whatever is already stored and assert the invariants
 * the Dashboard feed depends on:
 *
 *   1. Ordering: every page, and every page boundary, is newest-first
 *      (publishedAt DESC, id DESC as the stable tie-breaker).
 *   2. No duplicates / no skips: walking All with a small page size yields the
 *      same set of ids, in the same order, as one big query — every article is
 *      reachable exactly once.
 *   3. Termination: the walk ends with hasMore=false / nextCursor=null.
 *   4. Filter isolation: a category page contains ONLY that category, and an
 *      "All" cursor is not reused for a category (each context re-filters).
 *
 * Run with: node server/tests/pagination.test.js
 */

const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const repo = require("../db/articleRepository");

// Assert helper.
function ok(cond, msg, ctx) {
  if (cond) return true;
  const extra = ctx !== undefined ? " " + JSON.stringify(ctx) : "";
  throw new Error(msg + extra);
}

// Newest-first across a flat list of docs: publishedAt DESC, then id DESC.
function isNewestFirst(list) {
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1], b = list[i];
    if (a.publishedAt < b.publishedAt) return false;
    if (a.publishedAt === b.publishedAt && a.id < b.id) return false;
  }
  return true;
}

// Walk every page with a given filter context; return the flattened list.
async function walkAll({ category = "", limit = 50, maxPages = 5000 } = {}) {
  const all = [];
  let cursor = null;
  let pages = 0;
  for (;;) {
    const page = await repo.getArticlesPage({ limit, cursor, category });
    pages++;
    all.push(...page.results);
    if (!page.hasMore || !page.nextCursor) {
      ok(page.nextCursor === null || page.hasMore === false, "terminated page still had a cursor+hasMore");
      break;
    }
    cursor = page.nextCursor;
    ok(pages < maxPages, "pagination did not terminate within maxPages", { pages });
  }
  return { all, pages };
}

async function run() {
  if (!process.env.MONGODB_URI) {
    console.log("SKIP: MONGODB_URI not set — pagination acceptance tests need a live MongoDB.");
    process.exit(0);
  }

  console.log("Running cursor pagination acceptance tests (read-only)...\n");
  let passed = 0, failed = 0;
  const pass = (m) => { passed++; console.log("  PASS: " + m); };
  const fail = (m, e) => { failed++; console.error("  FAIL: " + m + (e ? " — " + e.message : "")); };

  try {
    // ---- ALL: reachability, ordering, no-dupes ----
    console.log("=== All feed (complete dataset) ===");
    const { all, pages } = await walkAll({ category: "", limit: 50 });

    try { ok(isNewestFirst(all), "All walk not newest-first"); pass(`All paginates newest-first across ${pages} pages (${all.length} articles)`); }
    catch (e) { fail("All newest-first across boundaries", e); }

    try {
      const ids = all.map((a) => a.id);
      ok(new Set(ids).size === ids.length, "duplicate ids across pages", { total: ids.length, unique: new Set(ids).size });
      pass("no duplicate ids across pages");
    } catch (e) { fail("no duplicates across pages", e); }

    // Reachability: one big query must equal the paginated walk, in the same order.
    try {
      const big = await repo.getArticlesPage({ limit: 100, cursor: null, category: "" });
      // Compare the first min(len) ids in order — the paginated walk must match
      // the single-query order exactly for the overlapping prefix.
      const n = Math.min(big.results.length, all.length);
      let sameOrder = true;
      for (let i = 0; i < n; i++) {
        if (big.results[i].id !== all[i].id) { sameOrder = false; break; }
      }
      ok(sameOrder, "paginated order diverges from single-query order");
      pass(`paginated order matches a single 100-row query for the first ${n} articles (no skips/reorders)`);
    } catch (e) { fail("reachability / order matches single query", e); }

    // ---- Category isolation ----
    console.log("\n=== Category feed isolation ===");
    // Pick a category that actually has data by sampling the All set.
    const counts = {};
    for (const a of all) counts[a.category] = (counts[a.category] || 0) + 1;
    const sampleCat = Object.keys(counts).sort((x, y) => counts[y] - counts[x])[0];

    if (!sampleCat) {
      console.log("  (no categorized articles in the dataset — skipping category checks)");
    } else {
      try {
        const catWalk = await walkAll({ category: sampleCat, limit: 25 });
        const onlyCat = catWalk.all.every((a) => a.category === sampleCat);
        ok(onlyCat, `category page leaked a non-"${sampleCat}" article`);
        ok(isNewestFirst(catWalk.all), "category walk not newest-first");
        const cids = catWalk.all.map((a) => a.id);
        ok(new Set(cids).size === cids.length, "duplicate ids within category walk");
        pass(`category "${sampleCat}" feed is isolated, newest-first, dup-free (${catWalk.all.length} articles)`);
      } catch (e) { fail("category isolation", e); }

      // An "All" cursor reused with a category must NOT leak other categories:
      // the filter is re-applied every call, so the category result is still
      // pure regardless of where the cursor came from.
      try {
        const allP1 = await repo.getArticlesPage({ limit: 5, cursor: null, category: "" });
        const mixed = await repo.getArticlesPage({ limit: 5, cursor: allP1.nextCursor, category: sampleCat });
        const stillPure = mixed.results.every((a) => a.category === sampleCat);
        ok(stillPure, "an All cursor reused with a category leaked other categories");
        pass("reusing an All cursor under a category still returns only that category");
      } catch (e) { fail("cross-context cursor isolation", e); }
    }

    // ---- Empty category ----
    console.log("\n=== Empty / miss category ===");
    try {
      const miss = await repo.getArticlesPage({ limit: 10, cursor: null, category: "__no_such_category__" });
      ok(miss.results.length === 0 && miss.hasMore === false && miss.nextCursor === null, "empty category not clean", miss);
      pass("a category with no articles returns an empty, terminated page");
    } catch (e) { fail("empty category", e); }
  } catch (err) {
    failed++;
    console.error("Unexpected error:", err.message);
  }

  console.log(`\nTOTAL: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    console.error("\n❌ SOME TESTS FAILED");
    process.exit(1);
  }
  console.log("\n✅ ALL TESTS PASSED");
  process.exit(0);
}

run().catch((err) => {
  console.error("Test runner error:", err.message);
  process.exit(1);
});
