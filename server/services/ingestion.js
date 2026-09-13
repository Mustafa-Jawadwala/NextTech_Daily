const { getProvider } = require("../providers");
const { enrichArticle } = require("./enrichArticle");
const articleRepository = require("../db/articleRepository");

const DEFAULT_INTERVAL_MINUTES = 15;

let running = false;
let intervalHandle = null;

/**
 * One ingestion pass:
 *   provider.fetchArticles() -> normalized articles
 *     -> for each: dedup check (id or url) -> skip if seen
 *                  -> persist raw -> enrichArticle() -> persist enriched
 *
 * This is the ONLY place ingestion logic lives — both the background
 * scheduler (startScheduler below) and /api/news's empty-database
 * bootstrap fallback (server.js) call this same function rather than
 * duplicating the fetch/dedup/persist/enrich flow.
 *
 * Sequential per article (not parallel) on purpose: this runs
 * unattended in the background now, not in the middle of a user
 * request, so there's no reason to burst all of Gemini/Google Fact
 * Check calls at once — sequential keeps memory and API load bounded.
 *
 * Never throws for a single bad article — logs and moves on (batch
 * requirement: one bad article must not stop the run). DOES throw if
 * the provider fetch itself fails, since there's nothing to ingest in
 * that case; callers (below, and server.js's bootstrap path) handle
 * that.
 *
 * Overlap-safe: if a run is already in progress, a second call returns
 * immediately with `{ skipped: true }` instead of starting a second
 * concurrent pass.
 *
 * Logs only concise counts — never full article objects, never
 * credentials.
 */
async function runIngestion() {
  if (running) {
    console.log("[NextTech Daily] Ingestion already in progress — skipping this trigger");
    return { skipped: true };
  }

  running = true;
  const stats = { fetched: 0, new: 0, duplicates: 0, enriched: 0, failed: 0 };

  try {
    console.log("[NextTech Daily] Background ingestion started");

    let articles;
    try {
      articles = await getProvider().fetchArticles();
    } catch (err) {
      console.error("[NextTech Daily] Ingestion: provider fetch failed:", err.message);
      throw err;
    }
    stats.fetched = articles.length;

    for (const article of articles) {
      try {
        let exists = false;
        try {
          exists = await articleRepository.articleExists({ id: article.id, url: article.url });
        } catch (err) {
          // Can't confirm it's a duplicate — treat as new rather than
          // silently dropping a potentially-fresh article.
          console.warn(`[NextTech Daily] Ingestion: duplicate check failed for "${article.title}", treating as new:`, err.message);
        }

        if (exists) {
          stats.duplicates++;
          continue;
        }
        stats.new++;

        try {
          await articleRepository.upsertArticle(article);
        } catch (err) {
          console.warn(`[NextTech Daily] Ingestion: persistence failed for "${article.title}":`, err.message);
        }

        let enrichedArticle;
        try {
          const enrichment = await enrichArticle(article, article.id);
          enrichedArticle = { ...article, ...enrichment };
          stats.enriched++;
        } catch (err) {
          // enrichArticle is designed to never throw, but this guard means
          // one unexpected failure still leaves the article stored — just
          // without AI enrichment — instead of losing it.
          console.warn(`[NextTech Daily] Ingestion: enrichment failed for "${article.title}":`, err.message);
          enrichedArticle = {
            ...article,
            category: "world",
            summary: article.description || "AI summary is not available for this story.",
            simpleExplanation: article.description || "A simplified explanation is not available for this story.",
            sentiment: "neutral",
            trust: null,
          };
          stats.failed++;
        }

        try {
          await articleRepository.upsertArticle(enrichedArticle);
        } catch (err) {
          console.warn(`[NextTech Daily] Ingestion: enrichment update failed for "${article.title}":`, err.message);
        }
      } catch (err) {
        // Belt-and-suspenders: one unexpected error on one article must
        // never stop the rest of the run.
        stats.failed++;
        console.warn("[NextTech Daily] Ingestion: unexpected error on an article, skipping it:", err.message);
      }
    }

    console.log(
      `[NextTech Daily] Background ingestion finished — ` +
      `Fetched: ${stats.fetched}, New: ${stats.new}, Duplicates skipped: ${stats.duplicates}, ` +
      `Enriched: ${stats.enriched}, Failed: ${stats.failed}`
    );
    return stats;
  } finally {
    running = false;
  }
}

/**
 * Starts the interval-based background scheduler. Interval is
 * configurable via NEWS_INGEST_INTERVAL_MINUTES (default 15 — see
 * .env.example). No cron/queue/worker infrastructure — just
 * setInterval calling the same runIngestion() above; overlap
 * protection lives inside runIngestion itself, so a slow run simply
 * causes the next tick to skip rather than stack up.
 *
 * A run failing (e.g. provider down) is caught here so it can never
 * crash the process or stop future scheduled ticks.
 */
function startScheduler() {
  const minutes = Number(process.env.NEWS_INGEST_INTERVAL_MINUTES) || DEFAULT_INTERVAL_MINUTES;
  const intervalMs = minutes * 60 * 1000;

  console.log(`[NextTech Daily] Background ingestion scheduler started — every ${minutes} minute(s)`);

  intervalHandle = setInterval(() => {
    runIngestion().catch((err) => {
      console.error("[NextTech Daily] Scheduled ingestion run failed:", err.message);
    });
  }, intervalMs);

  // Don't let this interval alone keep the process alive (e.g. in tests).
  if (intervalHandle.unref) intervalHandle.unref();

  return intervalHandle;
}

function stopScheduler() {
  if (intervalHandle) clearInterval(intervalHandle);
  intervalHandle = null;
}

module.exports = { runIngestion, startScheduler, stopScheduler };
