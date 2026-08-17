const express = require("express");
const axios = require("axios");
const cors = require("cors");
require("dotenv").config();

const { enrichArticle } = require("./services/enrichArticle");

const app = express();
const PORT = 5000;

app.use(cors());

app.get("/", (req, res) => {
    res.send("NewsMind AI Backend Running 🚀");
});

/**
 * Fetches the latest articles from newsdata.io, then runs each one through
 * the enrichment pipeline: Gemini categorizes/summarizes/simplifies/scores
 * sentiment and gives an AI fact-check opinion, Google Fact Check Tools
 * cross-checks against real published fact-checks when available, and the
 * two are combined into one trust score. Enrichment is cached per article
 * (see services/cache.js) and never throws — a failed article falls back
 * to its raw description rather than breaking the whole response.
 */
app.get("/api/news", async (req, res) => {
    try {
        const response = await axios.get(
            `https://newsdata.io/api/1/latest?apikey=${process.env.NEWSDATA_API_KEY}&language=en`
        );

        const rawArticles = response.data.results || [];

        const enrichedResults = await Promise.all(
            rawArticles.map(async (article) => {
                const id = article.article_id || article.link;
                const enrichment = await enrichArticle(article, id);
                return { ...article, ...enrichment };
            })
        );

        res.json({ ...response.data, results: enrichedResults });
    } catch (error) {
        console.error(error.message);
        res.status(500).json({
            message: "Failed to fetch news"
        });
    }
});

app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
    if (!process.env.GEMINI_API_KEY) {
        console.warn("⚠  GEMINI_API_KEY not set — articles will fall back to raw descriptions, no AI summary/fact-check.");
    }
    if (!process.env.GOOGLE_FACTCHECK_API_KEY) {
        console.warn("⚠  GOOGLE_FACTCHECK_API_KEY not set — trust scores will be AI-only, no Google cross-check.");
    }
});
