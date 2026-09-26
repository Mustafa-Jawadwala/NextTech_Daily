/**
 * Persistence + concurrency tests for the GNews daily-budget guard.
 *
 * Unlike dedup.test.js (which exercises the in-memory fallback with no DB),
 * this file connects to the real MongoDB configured in server/.env and proves:
 *   1. the count survives a "restart" (a brand-new module instance reads the
 *      same count back from MongoDB), and
 *   2. concurrent reservations near the ceiling can never collectively exceed
 *      the budget (atomic $inc + rollback).
 *
 * It NEVER touches the real production day counter: every test pins an isolated
 * fake day key via _setDayKeyForTest and deletes that document on the way out.
 *
 * Run with: node server/tests/gnewsBudget.test.js
 */

const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const budget = require("../services/gnewsBudget");

// Unique isolated day keys so a crashed prior run can never pollute this one,
// and this run can never touch the real "YYYY-MM-DD" production counter.
const RUN = Date.now();
const DAY_A = `__test__${RUN}__a`;
const DAY_B = `__test__${RUN}__b`;

async function run() {
  if (!process.env.MONGODB_URI) {
    console.log("SKIP: MONGODB_URI not set — persistence/concurrency tests need a live MongoDB.");
    process.exit(0);
  }

  console.log("Running GNews budget persistence + concurrency tests...\n");
  let passed = 0, failed = 0;

  try {
    // ---- Persistence across a simulated restart ----
    console.log("=== Persistence (survives restart) ===");
    process.env.GNEWS_DAILY_REQUEST_BUDGET = "10";
    budget._setDayKeyForTest(DAY_A);
    await budget._reset();

    await budget.tryConsume();
    await budget.tryConsume();
    const third = await budget.tryConsume(); // used should be 3, persisted
    if (third.persisted && third.used === 3) {
      passed++; console.log("  PASS: three reservations persisted to MongoDB (used=3)");
    } else { failed++; console.error("  FAIL: expected persisted used=3, got", third); }

    // Simulate a backend restart: drop the cached module and load a fresh copy.
    // The fresh instance has zero in-memory state; any count it reports must
    // have come from MongoDB.
    delete require.cache[require.resolve("../services/gnewsBudget")];
    const budgetAfterRestart = require("../services/gnewsBudget");
    budgetAfterRestart._setDayKeyForTest(DAY_A);

    const snap = await budgetAfterRestart.snapshot();
    if (snap.persisted && snap.used === 3) {
      passed++; console.log("  PASS: fresh module instance reads count=3 back from MongoDB (restart-safe)");
    } else { failed++; console.error("  FAIL: expected used=3 after restart, got", snap); }

    const next = await budgetAfterRestart.tryConsume();
    if (next.allowed && next.used === 4) {
      passed++; console.log("  PASS: counting resumes from the persisted value (next used=4)");
    } else { failed++; console.error("  FAIL: expected resume at used=4, got", next); }

    await budgetAfterRestart._reset();

    // ---- Concurrency: parallel reservations must not exceed the budget ----
    console.log("\n=== Concurrency (no race past the ceiling) ===");
    const CAP = 5;
    process.env.GNEWS_DAILY_REQUEST_BUDGET = String(CAP);
    budgetAfterRestart._setDayKeyForTest(DAY_B);
    await budgetAfterRestart._reset();

    const results = await Promise.all(
      Array.from({ length: 20 }, () => budgetAfterRestart.tryConsume())
    );
    const allowedCount = results.filter((r) => r.allowed).length;
    if (allowedCount === CAP) {
      passed++; console.log(`  PASS: 20 concurrent reservations, exactly ${CAP} allowed`);
    } else { failed++; console.error(`  FAIL: expected ${CAP} allowed, got ${allowedCount}`); }

    const finalSnap = await budgetAfterRestart.snapshot();
    if (finalSnap.used === CAP) {
      passed++; console.log(`  PASS: persisted count settled at exactly ${CAP} (denied attempts rolled back)`);
    } else { failed++; console.error(`  FAIL: expected persisted count ${CAP}, got`, finalSnap); }

    const denied = await budgetAfterRestart.tryConsume();
    const afterDenied = await budgetAfterRestart.snapshot();
    if (!denied.allowed && afterDenied.used === CAP) {
      passed++; console.log("  PASS: a further denied attempt does not inflate the persisted count");
    } else { failed++; console.error("  FAIL: denied attempt changed persisted count", { denied, afterDenied }); }

    // ---- Cleanup: remove both isolated test-day documents ----
    await budgetAfterRestart._reset();
    budgetAfterRestart._setDayKeyForTest(DAY_A);
    await budgetAfterRestart._reset();
    budgetAfterRestart._setDayKeyForTest(null);
  } finally {
    delete process.env.GNEWS_DAILY_REQUEST_BUDGET;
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
