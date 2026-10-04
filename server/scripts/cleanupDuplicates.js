/**
 * NextTech Daily — Duplicate Cleanup Script (Phase 5)
 *
 * SAFE, IDEMPOTENT, NON-DESTRUCTIVE BY DEFAULT.
 *
 * Identifies duplicate articles in MongoDB using high-confidence
 * deterministic criteria only: identical `id` or identical
 * `normalizedUrl`. No semantic/near-duplicate deletion.
 *
 * Usage:
 *   MONGODB_URI="..." node server/scripts/cleanupDuplicates.js
 *   MONGODB_URI="..." node server/scripts/cleanupDuplicates.js --dry-run
 *   MONGODB_URI="..." node server/scripts/cleanupDuplicates.js --delete
 *
 * Default: --dry-run (reports what would be removed without deleting).
 * Actual deletion requires --delete flag for safety.
 */

require("dotenv").config({ path: "./.env" });
const { getDb } = require("../db/mongodb");

const DRY_RUN = !process.argv.includes("--delete");
const MAX_REPORT = 50;

function log(msg) {
  console.log(`[cleanup] ${msg}`);
}

async function main() {
  const db = await getDb();
  const coll = db.collection("articles");
  const report = { checked: 0, dupById: 0, dupByUrl: 0, dupByTitle: 0, wouldDelete: 0, deleted: 0, errors: [] };

  // ── 1. Exact duplicate IDs ────────────────────────────────────
  log("Scanning for duplicate IDs...");
  const idGroups = await coll
    .aggregate([
      { $group: { _id: "$id", count: { $sum: 1 }, ids: { $push: "$_id" }, docs: { $push: { id: "$id", publishedAt: "$publishedAt", url: "$url", title: "$title" } } } },
      { $match: { count: { $gt: 1 } } },
      { $sort: { "_id": 1 } },
    ])
    .toArray();

  for (const group of idGroups) {
    report.checked += group.count;
    report.dupById += group.count - 1;
    // Keep the newest by publishedAt, remove the rest
    const sorted = group.docs.sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt));
    const keep = sorted[0];
    const remove = sorted.slice(1);

    log(`ID duplicate "${group._id}": ${group.count} copies, keeping newest (${keep.publishedAt}), removing ${remove.length}`);

    if (DRY_RUN) {
      report.wouldDelete += remove.length;
      for (const r of remove) log(`  [DRY-RUN] Would remove _id=${r} title="${r.title}"`);
    } else {
      for (const r of remove) {
        try {
          await coll.deleteOne({ _id: r });
          report.deleted++;
          log(`  Deleted _id=${r}`);
        } catch (err) {
          report.errors.push(`delete _id=${r}: ${err.message}`);
        }
      }
    }

    if (report.checked >= MAX_REPORT * 2) break; // safety cap for reporting
  }

  // ── 2. Exact duplicate normalizedUrl ──────────────────────────
  log("Scanning for duplicate normalizedUrl...");
  const urlGroups = await coll
    .aggregate([
      { $match: { normalizedUrl: { $ne: null } } },
      { $group: { _id: "$normalizedUrl", count: { $sum: 1 }, ids: { $push: "$_id" }, docs: { $push: { _id: "$_id", id: "$id", publishedAt: "$publishedAt", url: "$url", title: "$title" } } } },
      { $match: { count: { $gt: 1 } } },
      { $sort: { "_id": 1 } },
    ])
    .toArray();

  for (const group of urlGroups) {
    report.checked += group.count;
    report.dupByUrl += group.count - 1;
    const sorted = group.docs.sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt));
    const remove = sorted.slice(1);

    log(`URL duplicate "${group._id.substring(0, 80)}...": ${group.count} copies, keeping newest, removing ${remove.length}`);

    if (DRY_RUN) {
      report.wouldDelete += remove.length;
      for (const r of remove) log(`  [DRY-RUN] Would remove _id=${r._id} title="${r.title}"`);
    } else {
      for (const r of remove) {
        try {
          await coll.deleteOne({ _id: r._id });
          report.deleted++;
          log(`  Deleted _id=${r._id}`);
        } catch (err) {
          report.errors.push(`delete _id=${r._id}: ${err.message}`);
        }
      }
    }

    if (report.checked >= MAX_REPORT * 2) break;
  }

  // ── 3. Summary ────────────────────────────────────────────────
  log("=== CLEANUP SUMMARY ===");
  log(`Mode: ${DRY_RUN ? "DRY-RUN (no deletions)" : "DELETE"}`);
  log(`Duplicate IDs found: ${report.dupById}`);
  log(`Duplicate URLs found: ${report.dupByUrl}`);
  log(`Would delete: ${report.wouldDelete}`);
  log(`Actually deleted: ${report.deleted}`);
  log(`Errors: ${report.errors.length}`);
  if (report.errors.length > 0) {
    for (const e of report.errors) log(`  ERROR: ${e}`);
  }

  if (DRY_RUN && (report.dupById > 0 || report.dupByUrl > 0)) {
    log("Run with --delete to perform actual cleanup.");
  } else if (!DRY_RUN) {
    log("Cleanup complete.");
  } else {
    log("No duplicates found.");
  }
}

main().catch((err) => {
  console.error("[cleanup] Fatal:", err.message);
  process.exit(1);
});
