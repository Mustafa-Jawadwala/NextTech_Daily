/**
 * Single point of truth for which news provider is active.
 *
 * Every provider must export one function:
 *   fetchArticles() -> Promise<InternalArticleSchema[]>
 * (see providers/newsData.js for the schema shape and field-by-field
 * mapping comments).
 *
 * ---- THIS IS THE GNEWS EXTENSION POINT ----
 * To add GNews later:
 *   1. Create server/providers/gnews.js exporting the same
 *      fetchArticles() contract, mapping GNews's response shape onto
 *      the identical internal Article Schema.
 *   2. Add it to the PROVIDERS map below (currently commented out).
 *   3. Set NEWS_PROVIDER=gnews in the environment.
 * Nothing in server.js, enrichArticle.js, gemini.js, googleFactCheck.js,
 * trustScore.js, or the React frontend needs to change — they all
 * consume the normalized schema, not provider-specific fields.
 * GNews is NOT implemented yet — do not add its API key until that
 * task actually starts.
 */
const newsData = require("./newsData");

const PROVIDER_NAME = process.env.NEWS_PROVIDER || "newsdata";

const PROVIDERS = {
  newsdata: newsData,
  // gnews: require("./gnews"), // future provider — same fetchArticles() contract
};

function getProvider() {
  const provider = PROVIDERS[PROVIDER_NAME];
  if (!provider) {
    throw new Error(
      `Unknown NEWS_PROVIDER "${PROVIDER_NAME}". Available: ${Object.keys(PROVIDERS).join(", ")}`
    );
  }
  return provider;
}

module.exports = { getProvider };
