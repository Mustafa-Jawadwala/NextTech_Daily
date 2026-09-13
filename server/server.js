const express = require("express");
const cors = require("cors");
require("dotenv").config();

const { getDb } = require("./db/mongodb");
const articleRepository = require("./db/articleRepository");
const { runIngestion, startScheduler } = require("./services/ingestion");

const app = express();
const PORT = 5000;

app.use(cors());

app.get("/", (req, res) => {
    res.send("NewsMind AI Backend Running 🚀");
});

/**
 * READ: MongoDB -> React.
 *
 * Preferred path — always tried first: read already-processed articles
 * straight from MongoDB (see articleRepository.getRecentArticles).
 * When articles exist, this returns immediately — no NewsData call, no
 * Gemini call, no Google Fact Check call. Fresh articles now arrive
 * independently via the background ingestion scheduler (see
 * services/ingestion.js, started below) — a normal read never waits on
 * or triggers that pipeline.
 *
 * Two edge cases, handled differently on purpose:
 *  - MongoDB reachable but genuinely empty (first run, before the
 *    background scheduler's first pass completes) -> falls back to a
 *    one-off runIngestion() call — the exact same fetch/dedup/persist/
 *    enrich logic the scheduler uses, not a duplicate implementation —
 *    then re-reads MongoDB so the response reflects what got stored.
 *  - MongoDB read itself fails (connection/auth/etc error) -> does
 *    NOT fall back to ingestion. A transient MongoDB blip should never
 *    turn into every concurrent request re-triggering the expensive
 *    NewsData -> Gemini -> Google pipeline; it degrades to an empty,
 *    honest result instead, same as the "no articles" response shape,
 *    and logs a sanitized (message-only) warning.
 *
 * Response shape is always { results: Article[] } — predictable
 * regardless of which path served it, and regardless of failure (never
 * a missing/undefined field, never fabricated/mock articles).
 */
app.get("/api/news", async (req, res) => {
    let storedArticles;
    try {
        storedArticles = await articleRepository.getRecentArticles();
    } catch (err) {
        console.warn("[NextTech Daily] MongoDB read failed for /api/news, returning empty result:", err.message);
        return res.json({ results: [] });
    }

    if (storedArticles.length > 0) {
        return res.json({ results: storedArticles });
    }

    // MongoDB is up but empty — bootstrap it via the same ingestion
    // service the scheduler uses, then re-read.
    try {
        await runIngestion();
    } catch (error) {
        console.error("[NextTech Daily] Bootstrap ingestion failed:", error.message);
        return res.status(502).json({ message: "Failed to fetch news from the provider", results: [] });
    }

    try {
        storedArticles = await articleRepository.getRecentArticles();
    } catch (err) {
        console.warn("[NextTech Daily] MongoDB read failed after bootstrap ingestion:", err.message);
        return res.json({ results: [] });
    }

    res.json({ results: storedArticles });
});

/**
 * READ single article: MongoDB -> React.
 *
 * Used by the article detail page instead of relying on the article
 * already being present in whatever page of getRecentArticles() the
 * client happens to have loaded — a related-article link, a bookmark,
 * or a shared link to a story that's since aged out of the top of
 * /api/news would otherwise be unreachable even though it's still
 * stored. Direct MongoDB lookup by the normalized id
 * (articleRepository.findArticleById), so it works regardless of feed
 * pagination/recency.
 *
 * Distinct response shape from the list endpoint on purpose — a single
 * resource ({ result }) rather than a collection ({ results: [] }), so
 * the frontend can't confuse the two.
 */
app.get("/api/news/:id", async (req, res) => {
    let article;
    try {
        article = await articleRepository.findArticleById(req.params.id);
    } catch (err) {
        console.warn(`[NextTech Daily] MongoDB read failed for /api/news/${req.params.id}:`, err.message);
        return res.status(503).json({ message: "Article lookup temporarily unavailable" });
    }

    if (!article) {
        return res.status(404).json({ message: "Article not found" });
    }

    res.json({ result: article });
});

app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
    if (!process.env.GEMINI_API_KEY) {
        console.warn("⚠  GEMINI_API_KEY not set — articles will fall back to raw descriptions, no AI summary/fact-check.");
    }
    if (!process.env.GOOGLE_FACTCHECK_API_KEY) {
        console.warn("⚠  GOOGLE_FACTCHECK_API_KEY not set — trust scores will be AI-only, no Google cross-check.");
    }
    if (!process.env.MONGODB_URI) {
        console.warn("⚠  MONGODB_URI not set — articles will not be persisted to MongoDB, background ingestion disabled.");
    } else {
        // Fire-and-forget warm-up so a bad connection string or unreachable
        // cluster shows up in the logs right away, without delaying (or
        // ever crashing) server startup.
        getDb().catch(() => {
            console.warn("⚠  MongoDB connection failed at startup — persistence will keep retrying on each request.");
        });

        startScheduler();

        // One initial pass shortly after startup so the database can
        // populate without requiring a user to hit /api/news first.
        // Fire-and-forget — must never block or crash Express startup.
        runIngestion().catch((err) => {
            console.warn("[NextTech Daily] Initial ingestion run failed:", err.message);
        });
    }
});
