/*
 * Daily GNews request budget guard — persisted across restarts.
 *
 * GNews enforces a hard external limit of 500 requests/day on this account.
 * This guard is a last-line safety net so that no combination of scheduled
 * ticks, the startup pass, the /api/news bootstrap, manual/controlled runs, or
 * a future feed change can ever push backend GNews consumption past the
 * configured budget within one UTC calendar day.
 *
 * Persistence:
 *  - The counter is stored in MongoDB (collection "gnews_quota"), one tiny
 *    document per UTC day: { _id: "YYYY-MM-DD", day: "YYYY-MM-DD", count: N }.
 *    A backend restart therefore resumes from the real count instead of
 *    resetting to zero. NOTHING else is persisted — no request contents, no
 *    URLs, no credentials, no article data. Just the day + an integer count.
 *  - The reservation is atomic: findOneAndUpdate($inc) reserves a slot at the
 *    database server, so concurrent runs (or racing processes) can never
 *    collectively exceed the budget. If the post-increment count exceeds the
 *    budget, the increment is rolled back and the request is denied.
 *  - If MongoDB is unavailable, it degrades to an in-memory counter for the
 *    life of the process (logged once), so ingestion is still capped — it just
 *    can't survive a restart while the database is down.
 *
 * Counting rules:
 *  - Counts REAL backend GNews provider calls only. It is consumed once per
 *    ingestion run (each run performs exactly one GNews fetch), BEFORE the
 *    network call — so a failed network attempt still counts once (the slot was
 *    genuinely spent against the daily limit).
 *  - A denied attempt does NOT increment (the atomic increment is rolled back),
 *    so it never counts "fake" requests.
 *  - Resets automatically when the UTC calendar day rolls over (a new day key
 *    means a new document, starting at zero).
 *  - Never touches AI enrichment or deduplication.
 *
 * The default budget equals the hard limit (500); the scheduler is tuned to
 * sit well below that (~360/day), so in normal operation this guard never
 * trips — it only engages if something abnormal starts burning requests.
 */

const { getDb } = require("../db/mongodb");

const DEFAULT_BUDGET = 500;
const COLLECTION = "gnews_quota";

/** Reads GNEWS_DAILY_REQUEST_BUDGET (positive integer) or falls back to 500. */
function configuredBudget() {
  const raw = Number(process.env.GNEWS_DAILY_REQUEST_BUDGET);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : DEFAULT_BUDGET;
}

// In-memory fallback state, used only when MongoDB is unreachable.
let memDayKey = null; // "YYYY-MM-DD" (UTC) of the fallback window currently open
let memUsed = 0;      // requests consumed in that fallback window
let warnedNoDb = false; // so the DB-unavailable warning is logged at most once

// Test-only override for the "current day" so persistence/concurrency tests can
// operate on an isolated key without touching the real day's production count.
let dayKeyOverride = null;

function currentDayKey() {
  if (dayKeyOverride) return dayKeyOverride;
  return new Date().toISOString().slice(0, 10);
}

/** Rolls the in-memory fallback counter over when the UTC day changes. */
function memRolloverIfNeeded() {
  const today = currentDayKey();
  if (today !== memDayKey) {
    memDayKey = today;
    memUsed = 0;
  }
}

function warnDbUnavailableOnce(err) {
  if (!warnedNoDb) {
    warnedNoDb = true;
    console.warn(
      "[NextTech Daily] GNews budget: MongoDB unavailable, using in-memory counter " +
      "for this process (count will not survive a restart):",
      err && err.message ? err.message : err
    );
  }
}

/**
 * MongoDB findOneAndUpdate returns the document directly on driver v5/v6+, but
 * wraps it as { value, ok, ... } on older drivers. Normalize both to the doc.
 */
function unwrap(res) {
  if (res && typeof res === "object" && "value" in res && !("count" in res)) {
    return res.value;
  }
  return res;
}

/** In-memory reservation (fallback path). Single-threaded RMW is race-safe. */
function tryConsumeInMemory(budget) {
  memRolloverIfNeeded();
  if (memUsed >= budget) {
    return { allowed: false, used: memUsed, budget, persisted: false };
  }
  memUsed += 1;
  return { allowed: true, used: memUsed, budget, persisted: false };
}

/**
 * Attempts to reserve one GNews request against today's budget.
 * Resolves to { allowed, used, budget, persisted }. The counter is incremented
 * (and left incremented) ONLY when `allowed` is true; a denied attempt is
 * rolled back so it never inflates the count. Callers MUST skip the actual
 * fetch when `allowed` is false.
 */
async function tryConsume() {
  const budget = configuredBudget();
  const day = currentDayKey();

  let db;
  try {
    db = await getDb();
  } catch (err) {
    warnDbUnavailableOnce(err);
    return tryConsumeInMemory(budget);
  }

  try {
    // Atomic reserve: increment first (creating today's doc if needed), then
    // decide. Because the increment happens at the server, two concurrent
    // callers get two distinct post-increment counts and can't both slip past
    // the ceiling.
    const res = await db.collection(COLLECTION).findOneAndUpdate(
      { _id: day },
      { $inc: { count: 1 }, $setOnInsert: { day } },
      { upsert: true, returnDocument: "after" }
    );
    const doc = unwrap(res);
    const count = doc && typeof doc.count === "number" ? doc.count : 1;

    if (count > budget) {
      // Over budget — give the slot back so a denied attempt costs nothing.
      await db.collection(COLLECTION).updateOne({ _id: day }, { $inc: { count: -1 } });
      return { allowed: false, used: budget, budget, persisted: true };
    }
    return { allowed: true, used: count, budget, persisted: true };
  } catch (err) {
    warnDbUnavailableOnce(err);
    return tryConsumeInMemory(budget);
  }
}

/** Read-only view of the current window, for logging/diagnostics. */
async function snapshot() {
  const budget = configuredBudget();
  const day = currentDayKey();
  try {
    const db = await getDb();
    const doc = await db.collection(COLLECTION).findOne({ _id: day });
    return { used: doc && typeof doc.count === "number" ? doc.count : 0, budget, day, persisted: true };
  } catch (err) {
    warnDbUnavailableOnce(err);
    memRolloverIfNeeded();
    return { used: memUsed, budget, day, persisted: false };
  }
}

/** Test-only: reset both the in-memory window and today's persisted document. */
async function _reset() {
  memDayKey = null;
  memUsed = 0;
  const day = currentDayKey();
  try {
    const db = await getDb();
    await db.collection(COLLECTION).deleteOne({ _id: day });
  } catch {
    // No DB (e.g. unit tests without MONGODB_URI) — in-memory reset is enough.
  }
}

/** Test-only: pin the "current day" key to isolate tests from production data. */
function _setDayKeyForTest(key) {
  dayKeyOverride = key || null;
}

module.exports = { tryConsume, snapshot, configuredBudget, _reset, _setDayKeyForTest };
