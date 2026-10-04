/**
 * NextTech Daily — Polluted-Record Diagnostic (READ-ONLY)
 *
 * STRICTLY NON-DESTRUCTIVE. This script only READS from MongoDB. It performs
 * NO updateMany / deleteMany / upsert / mass re-enrichment and never modifies
 * a single document. Its sole purpose is to report on the historical
 * "polluted" records that were deliberately left untouched: articles that were
 * misclassified into `category: "world"` while their trust envelope shows the
 * enrichment source was actually unavailable (`trust.source: "unavailable"`) —
 * i.e. a failure that got mislabelled rather than flagged.
 *
 * Usage (from the server/ directory, same as cleanupDuplicates.js):
 *   MONGODB_URI="..." node server/scripts/diagnosePollutedRecords.js
 *   MONGODB_URI="..." node server/scripts/diagnosePollutedRecords.js --json
 *   MONGODB_URI="..." node server/scripts/diagnosePollutedRecords.js --limit 100
 *
 * There is no --delete / --fix flag on purpose: remediation is out of scope for
 * this diagnostic. See the "controlled re-enrichment" notes printed at the end
 * for what a future, human-supervised fix would require.
 */

require("dotenv").config({ path: "./.env" });
const { getDb } = require("../db/mongodb");

const AS_JSON = process.argv.includes("--json");
const limitArgIndex = process.argv.indexOf("--limit");
const SAMPLE_LIMIT = limitArgIndex !== -1 ? Number(process.argv[limitArgIndex + 1]) || 50 : 50;

// The "polluted" signature: mislabelled as world news, but the trust source
// says the enrichment provider was unavailable — so the category is not a real
// classification. Kept broad (matches both string and object trust shapes).
const POLLUTED_FILTER = {
  category: "world",
  "trust.source": "unavailable",
};

function log(msg) {
  if (!AS_JSON) console.log(`[diagnose] ${msg}`);
}

async function main() {
  const db = await getDb();
  const coll = db.collection("articles");

  // Read-only aggregates and a bounded sample. No cursor mutation.
  const totalArticles = await coll.estimatedDocumentCount();
  const pollutedCount = await coll.countDocuments(POLLUTED_FILTER);

  // For context: how many records carry the honest failure marker instead
  // (these are the correctly-flagged failures, NOT pollution).
  const flaggedFailedCount = await coll.countDocuments({ enrichmentFailed: true });

  const sample = await coll
    .find(POLLUTED_FILTER, {
      projection: {
        _id: 1,
        id: 1,
        title: 1,
        url: 1,
        source: 1,
        publishedAt: 1,
        ingestedAt: 1,
        category: 1,
        enrichmentFailed: 1,
        "trust.source": 1,
        "trust.score": 1,
      },
    })
    .sort({ publishedAt: -1 })
    .limit(SAMPLE_LIMIT)
    .toArray();

  const records = sample.map((doc) => ({
    _id: String(doc._id),
    id: doc.id ?? null,
    title: doc.title ?? null,
    url: doc.url ?? null,
    source: doc.source ?? null,
    publishedAt: doc.publishedAt ?? null,
    ingestedAt: doc.ingestedAt ?? null,
    category: doc.category ?? null,
    enrichmentFailed: doc.enrichmentFailed ?? false,
    trustSource: doc.trust?.source ?? null,
  }));

  if (AS_JSON) {
    console.log(
      JSON.stringify(
        {
          readOnly: true,
          filter: POLLUTED_FILTER,
          totals: { totalArticles, pollutedCount, flaggedFailedCount },
          sampleLimit: SAMPLE_LIMIT,
          sample: records,
        },
        null,
        2
      )
    );
    return;
  }

  log("=== POLLUTED-RECORD DIAGNOSTIC (READ-ONLY) ===");
  log(`Filter: ${JSON.stringify(POLLUTED_FILTER)}`);
  log(`Total articles in collection (estimate): ${totalArticles}`);
  log(`Polluted records (world + trust.source=unavailable): ${pollutedCount}`);
  log(`Correctly-flagged failures (enrichmentFailed=true): ${flaggedFailedCount}`);
  log(`Showing up to ${SAMPLE_LIMIT} sample records (newest first):`);
  log("");

  for (const r of records) {
    log(`- _id=${r._id} id=${r.id}`);
    log(`    title:      ${r.title}`);
    log(`    source:     ${r.source}`);
    log(`    published:  ${r.publishedAt}`);
    log(`    ingested:   ${r.ingestedAt}`);
    log(`    category:   ${r.category}   trust.source: ${r.trustSource}   enrichmentFailed: ${r.enrichmentFailed}`);
    log(`    url:        ${r.url}`);
  }

  log("");
  log("=== NOTES ON A FUTURE CONTROLLED RE-ENRICHMENT (NOT PERFORMED HERE) ===");
  log("A safe remediation would, per record: re-run enrichArticle() against the");
  log("original title/description/url, and only overwrite category/summary/");
  log("simpleExplanation/sentiment/trust when enrichment SUCCEEDS. On failure it");
  log("must leave the record as-is (or set enrichmentFailed=true) — never write a");
  log("second fabricated 'world'. It should be bounded (small batch size), rate-");
  log("limited to respect the Gemini/NVIDIA quotas, idempotent, and run as an");
  log("explicit, human-supervised one-off — NOT wired into the ingestion loop.");
  log("This script intentionally does none of that: it only reports.");
}

main().catch((err) => {
  console.error("[diagnose] Fatal:", err.message);
  process.exit(1);
});
