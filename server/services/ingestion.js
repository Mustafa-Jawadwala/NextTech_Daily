const { getProvider } = require("../providers");
const { enrichArticle } = require("./enrichArticle");
const gnewsBudget = require("./gnewsBudget");
const articleRepository = require("../db/articleRepository");
const { titleSimilarity, TITLE_SIMILARITY_THRESHOLD } = require("../db/articleRepository");

/**
 * Differentiated ingestion schedule.
 *
 * Global / worldwide coverage (unchanged):
 * - Technology worldwide: every 30 minutes
 * - AI worldwide: every 30 minutes
 * - Education India: every 60 minutes
 *
 * India coverage model (added — see the GNews coverage audit):
 * - CORE INDIA: `general-india` (broad top-headlines) every 20 min +
 *   `india-nation` (top-headlines category=nation) every 20 min. Together these
 *   carry national headlines and politics/policy signal.
 * - REGIONAL DISCOVERY: `india-regional` rotates one state/region keyword per
 *   tick through the /search endpoint (sorted newest-first). Rotation keeps it
 *   to a single request per tick — no regional query storm.
 * - PUBLIC INSTITUTIONS: `india-institutions` rotates one institution/national-
 *   development keyword per tick through /search. Coverage discovery only —
 *   attribution is preserved and viewpoints are never ranked or filtered.
 *
 * Every India /search feed carries country=in and sortby=publishedAt so it
 * surfaces fresh, genuinely-Indian local stories that never reach the general
 * headline feed. All feeds flow through the same dedup -> persist -> enrich
 * pipeline below; cross-publisher syndication is collapsed by the existing
 * title-similarity dedup.
 *
 * Quota: GNews's hard limit on this account is 500 requests/day. These
 * intervals total ~360 scheduled requests/day, leaving ~140/day of headroom
 * for the startup pass, controlled tests and retries. A process-level budget
 * guard (services/gnewsBudget.js) enforces the cap regardless.
 *
 * NEWS_INGEST_INTERVAL_MINUTES, if set, overrides ALL feed
 * intervals (backward compatibility with the previous single-interval config).
 */
const DEFAULT_FEEDS = [
  { name: "general-india", params: { country: "in", language: "en" }, intervalMinutes: 20 },
  { name: "india-nation", params: { endpoint: "top-headlines", country: "in", category: "nation", language: "en", max: 10 }, intervalMinutes: 20 },
  {
    name: "india-regional",
    params: { endpoint: "search", country: "in", language: "en", sortby: "publishedAt", max: 10 },
    // One region per tick, cycled in order. Keeps the daily request cost flat
    // (a single GNews call per tick) while still refreshing every region across
    // the rotation window — no all-states-every-cycle query storm.
    queryRotation: [
      "Uttarakhand", "Maharashtra", "Karnataka", "Gujarat", "Tamil Nadu", "Kerala",
      "West Bengal", "Rajasthan", "Uttar Pradesh", "Delhi", "Telangana", "Andhra Pradesh",
    ],
    intervalMinutes: 30,
  },
  {
    name: "india-institutions",
    params: { endpoint: "search", country: "in", language: "en", sortby: "publishedAt", max: 10 },
    // One institution/national-development topic per tick — coverage discovery,
    // not political ranking. Multiple sources per topic are retained by design.
    queryRotation: [
      "Election Commission of India", "Supreme Court India", "Parliament India",
      "Reserve Bank of India", "SEBI", "Lok Sabha", "Rajya Sabha",
    ],
    intervalMinutes: 30,
  },
  { name: "technology-worldwide", params: { category: "technology", language: "en" }, intervalMinutes: 30 },
  { name: "ai-worldwide", params: { category: "technology", keyword: "artificial intelligence", language: "en" }, intervalMinutes: 30 },
  { name: "education-india", params: { country: "in", category: "science", keyword: "education", language: "en" }, intervalMinutes: 60 },
];

// Per-feed overlap protection: feed name -> boolean
const running = new Map();
// Per-feed interval handles: feed name -> intervalId
const intervals = new Map();
// Per-feed rotation cursor for feeds that use `queryRotation`: name -> index
const rotationCursor = new Map();

/**
 * Resolves the effective GNews params for one run of a feed. For a rotating
 * feed it picks the current query from `queryRotation`, merges it in as the
 * search keyword, and advances the cursor so the next tick uses the next query.
 * Non-rotating feeds return their params unchanged.
 */
function resolveFeedParams(feed) {
  if (!Array.isArray(feed.queryRotation) || feed.queryRotation.length === 0) {
    return feed.params;
  }
  const idx = rotationCursor.get(feed.name) || 0;
  const query = feed.queryRotation[idx % feed.queryRotation.length];
  rotationCursor.set(feed.name, idx + 1);
  return { ...feed.params, q: query };
}

/**
 * One ingestion pass for a specific feed.
 *
 * Same pipeline as before:
 *   provider.fetchArticles(feedParams) -> normalized articles
 *     -> for each: dedup check (id, normalizedUrl, title similarity) -> skip if seen
 *                  -> persist raw -> enrichArticle() -> persist enriched
 *
 * This is the ONLY place ingestion logic lives — both the background
 * scheduler and /api/news's empty-database bootstrap fallback call this
 * function rather than duplicating the fetch/dedup/persist/enrich flow.
 *
 * Sequential per article (not parallel) on purpose: this runs
 * unattended in the background now, not in the middle of a user
 * request, so there's no reason to burst all of Gemini/Google Fact
 * Check calls at once — sequential keeps memory and API load bounded.
 *
 * Never throws for a single bad article — logs and moves on. DOES throw if
 * the provider fetch itself fails, since there's nothing to ingest
 * in that case; callers handle that.
 *
 * Overlap-safe: if a run for this feed is already in progress, a second
 * call returns immediately with `{ skipped: true }` instead of starting
 * a second concurrent pass.
 *
 * Logs only concise counts — never full article objects, never credentials.
 */
async function runIngestion(feedName = "general-india") {
  // Default to general-india feed params if a known feed name isn't provided
  // (used by server.js bootstrap/initial pass).
  const feed = DEFAULT_FEEDS.find((f) => f.name === feedName) || DEFAULT_FEEDS[0];

  if (running.get(feed.name)) {
    console.log(`[NextTech Daily] Ingestion for "${feed.name}" already in progress — skipping this trigger`);
    return { skipped: true };
  }

  running.set(feed.name, true);
  const stats = { fetched: 0, new: 0, duplicates: 0, enriched: 0, failed: 0 };

  try {
    // Quota guard: reserve one GNews request against the daily budget BEFORE
    // resolving the rotation query or hitting the network. If the budget is
    // exhausted we skip this run entirely rather than exceed the cap — and the
    // rotation cursor is left untouched, so no region/topic is silently burned.
    const budget = await gnewsBudget.tryConsume();
    if (!budget.allowed) {
      console.log(
        `[NextTech Daily] GNews daily request budget reached (${budget.used}/${budget.budget}) — ` +
        `skipping "${feed.name}" until the next UTC day.`
      );
      return { skipped: true, reason: "daily-budget", used: budget.used, budget: budget.budget };
    }

    console.log(`[NextTech Daily] Background ingestion started — feed: ${feed.name}`);

    let articles;
    try {
      articles = await getProvider().fetchArticles(resolveFeedParams(feed));
    } catch (err) {
      console.error(`[NextTech Daily] Ingestion: provider fetch failed for "${feed.name}":`, err.message);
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

        // Fallback: title similarity check catches the case where
        // both `id` and `url` differ but the article is the same
        // story (e.g. provider changed URL format). Uses a
        // conservative 0.9 threshold to avoid false positives.
        if (!exists) {
          try {
            const dupCandidate = await articleRepository.findArticleByTitleSimilarity(article);
            if (dupCandidate && titleSimilarity(article.title, dupCandidate.title) >= TITLE_SIMILARITY_THRESHOLD) {
              exists = true;
              console.log(`[NextTech Daily] Ingestion: dedup by title similarity — "${article.title}" matches existing "${dupCandidate.title}"`);
            }
          } catch (err) {
            // Title-similarity check failure is non-fatal —
            // we still try to persist the article.
            console.warn(`[NextTech Daily] Ingestion: title similarity check failed for "${article.title}", skipping fallback dedup:`, err.message);
          }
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
          // enrichArticle returns an honest failure marker (enrichmentFailed)
          // rather than throwing when both AI providers are down. Count it as
          // a failure, not an enrichment, and store it truthfully — never a
          // fabricated "world" category.
          if (enrichment.enrichmentFailed) {
            stats.failed++;
          } else {
            stats.enriched++;
          }
        } catch (err) {
          // enrichArticle is designed to never throw, but this guard means
          // one unexpected failure still leaves the article stored — flagged
          // as an HONEST enrichment failure (uncategorized, no fabricated
          // summary/sentiment/trust), never mislabeled "world".
          console.warn(`[NextTech Daily] Ingestion: enrichment failed for "${article.title}":`, err.message);
          enrichedArticle = {
            ...article,
            category: null,
            enrichmentFailed: true,
            summary: null,
            simpleExplanation: null,
            sentiment: null,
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
      `Feed: ${feed.name} — ` +
      `Fetched: ${stats.fetched}, New: ${stats.new}, Duplicates skipped: ${stats.duplicates}, ` +
      `Enriched: ${stats.enriched}, Failed: ${stats.failed}`
    );
    return stats;
  } finally {
    running.set(feed.name, false);
  }
}

/**
 * Starts the differentiated background scheduler — one interval per feed.
 * Feed intervals are fixed by DEFAULT_FEEDS (per-feed, 15–60 minutes).
 * NEWS_INGEST_INTERVAL_MINUTES, if set, overrides all feed intervals
 * (backward compatibility with the previous single-interval config).
 *
 * No cron/queue/worker infrastructure — just setInterval calling
 * the same runIngestion() above; overlap protection lives inside
 * runIngestion itself, so a slow run simply causes the next tick
 * to skip rather than stack up.
 *
 * A run failing (e.g. provider down) is caught here so it can never
 * crash the process or stop future scheduled ticks.
 */
function startScheduler() {
  const globalOverride = Number(process.env.NEWS_INGEST_INTERVAL_MINUTES);

  DEFAULT_FEEDS.forEach((feed, index) => {
    const minutes = globalOverride || feed.intervalMinutes;
    const intervalMs = minutes * 60 * 1000;

    // Deterministic staggering: offset each feed's start time by 15 seconds.
    // This prevents concurrent bursts to providers when the server starts
    // or when multiple intervals tick simultaneously.
    const staggerDelay = index * 15000;

    console.log(
      `[NextTech Daily] Ingestion scheduler started — ` +
      `feed: ${feed.name} — every ${minutes} minute(s) (stagger: ${staggerDelay}ms)`
    );

    setTimeout(() => {
      const handle = setInterval(() => {
        runIngestion(feed.name).catch((err) => {
          console.error(`[NextTech Daily] Scheduled ingestion run failed for "${feed.name}":`, err.message);
        });
      }, intervalMs);

      // Don't let this interval alone keep the process alive (e.g. in tests).
      if (handle.unref) handle.unref();
      intervals.set(feed.name, handle);
    }, staggerDelay);
  });

  return intervals;
}

function stopScheduler() {
  for (const [_name, handle] of intervals) {
    clearInterval(handle);
  }
  intervals.clear();
}

module.exports = { runIngestion, startScheduler, stopScheduler, DEFAULT_FEEDS };