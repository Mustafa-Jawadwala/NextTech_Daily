const express = require("express");
const cors = require("cors");
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });

const { getDb } = require("./db/mongodb");
const articleRepository = require("./db/articleRepository");
const { runIngestion, startScheduler } = require("./services/ingestion");
const { deduplicateArticles } = require("./services/deduplicate");
const { askAssistant, askAboutArticle } = require("./services/assistant");
const marketRouter = require("./routes/market");

const app = express();
const PORT = 5000;

app.use(cors());
app.use(express.json());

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

    if (storedArticles.length === 0) {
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
    }

    // API-level deduplication: keep most recent article for duplicates
    try {
        const dedupedArticles = deduplicateArticles(storedArticles);
        res.json({ results: dedupedArticles });
    } catch (err) {
        console.error("[NextTech Daily] API-level dedup failed:", err.message);
        // Return original articles if dedup fails, but log the error
        res.json({ results: storedArticles });
    }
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

/**
 * AI Assistant Endpoint
 * Accepts a user message and returns a grounded response using Groq.
 */
app.post("/api/assistant", async (req, res) => {
    const { message } = req.body || {};

    if (!message || typeof message !== "string" || message.trim() === "") {
        return res.status(400).json({
            success: false,
            error: "A non-empty message is required."
        });
    }

    try {
        const result = await askAssistant(message.trim());
        res.json({
            success: true,
            reply: result.message,
            sources: result.sources
        });
    } catch (err) {
        console.error("[Assistant API] Error:", err.message);
        res.status(500).json({
            success: false,
            error: "The AI Assistant is temporarily unavailable. Please try again later."
        });
    }
});

/**
 * Article-specific AI Assistant Endpoint.
 * Accepts { articleId, message }, loads THAT exact article from MongoDB,
 * and returns a response grounded strictly in that article.
 */
app.post("/api/assistant/article", async (req, res) => {
    const { articleId, message } = req.body || {};

    if (!articleId || typeof articleId !== "string" || articleId.trim() === "") {
        return res.status(400).json({
            success: false,
            error: "A valid articleId is required."
        });
    }
    if (!message || typeof message !== "string" || message.trim() === "") {
        return res.status(400).json({
            success: false,
            error: "A non-empty message is required."
        });
    }

    try {
        const result = await askAboutArticle(articleId.trim(), message.trim());
        res.json({
            success: true,
            reply: result.message,
            article: result.article
        });
    } catch (err) {
        if (err.code === "ARTICLE_NOT_FOUND") {
            return res.status(404).json({
                success: false,
                error: "That article could not be found."
            });
        }
        console.error("[Assistant Article API] Error:", err.message);
        res.status(500).json({
            success: false,
            error: "The AI Assistant is temporarily unavailable. Please try again later."
        });
    }
});

/**
 * Market page data (GET /api/market). Mounted as a router (see
 * routes/market.js) rather than inline like the news/assistant routes
 * above, because the Market backend is a self-contained feature with its
 * own service/provider/cache layer (services/market.js, providers/
 * finnhub.js, providers/indianMarket.js) — keeping its single route in
 * its own file keeps this new surface area out of the core news/AI code.
 */
app.use("/api/market", marketRouter);

// Export for focused deterministic tests (deduplication logic).
module.exports = { app, deduplicateArticles };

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
