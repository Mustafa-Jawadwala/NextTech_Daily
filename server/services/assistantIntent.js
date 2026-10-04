/**
 * Deterministic intent routing for the general AI Assistant (no LLM, no I/O).
 *
 * Why this exists: every message used to trigger the same pipeline — a regex
 * search over the whole article collection, ALL matches handed to the model,
 * and ALL matches returned to the UI as "sources". So "hello" (matching any
 * article whose body contains "hello") produced a greeting plus a wall of
 * links. The reply's shape must follow what the user actually asked, so the
 * message is classified first and each intent gets its own pipeline:
 *
 * Two independent decisions are made from the message:
 *   intent    -> the SHAPE of the reply (greeting / explain / compare / summary / news)
 *   usesNews  -> whether the question is about NewsDaily's news feed at all
 *
 *   greeting            -> short fixed reply, no retrieval, no sources, no model call
 *   usesNews === false  -> general-knowledge answer ("Explain what an API is"):
 *                          no retrieval, no sources
 *   usesNews === true   -> retrieve RELEVANT stories and attach only those.
 *                          A specific topic ("NVIDIA") with no matching story
 *                          returns ZERO stories — it never falls back to the
 *                          newest/random ones. Only a broad request ("what's
 *                          trending today?") may use the latest stories.
 */

const CASUAL_REPLIES = {
  greeting: "Hey! How can I help?",
  howAreYou: "Doing great, thanks for asking! How can I help?",
  thanks: "You're welcome! Anything else I can help with?",
  bye: "See you! Come back any time for the latest news.",
};

const GREETING_WORD = /^(?:hi+|hello+|hey+|heya|hiya|yo|sup|hola|namaste|howdy|greetings|good (?:morning|afternoon|evening))\b/;
const HOW_ARE_YOU = /^(?:how are you(?: doing)?|how r u|how'?s it going|how are things|what'?s up|whats up|wassup|how do you do)(?: today| there)?$/;
const THANKS = /^(?:thanks|thank you|thx|ty|cheers)(?: (?:a lot|so much|again|very much))?(?: [a-z]+)?$/;
const BYE = /^(?:bye|goodbye|see you|see ya|good night|cya)(?: (?:later|soon))?$/;

const normalize = (msg) =>
  String(msg || "")
    .toLowerCase()
    .replace(/[^a-z0-9'\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Returns "greeting" | "howAreYou" | "thanks" | "bye" | null for pure small talk. */
function casualKind(message) {
  const n = normalize(message);
  if (!n || n.split(" ").length > 7) return null;
  if (BYE.test(n)) return "bye";
  if (THANKS.test(n)) return "thanks";
  if (HOW_ARE_YOU.test(n)) return "howAreYou";
  const g = n.match(GREETING_WORD);
  if (g) {
    // "hello", "hey there", "hello how are you" — but NOT "hi, what's the AI news"
    const rest = n.slice(g[0].length).replace(/^ (?:there|everyone|team|assistant|buddy|friend)\b/, "").trim();
    if (rest === "") return "greeting";
    if (HOW_ARE_YOU.test(rest)) return "howAreYou";
  }
  return null;
}

const COMPARE = /\b(?:compare|compared|comparison|versus|vs|difference between|differences between|which is better|better than|pros and cons)\b/;
const SUMMARY = /\b(?:summari[sz]e|summary|tl dr|tldr|recap|sum up|brief me|rundown|roundup)\b/;
const EXPLAIN_VERB = /\b(?:explain|eli5|in simple terms|simply|how does|how do|why does|why is|why are|define|meaning of|what does .{1,40} mean)\b/;
const NEWS_WORD = /\b(?:what(?:'s| is)? new|what(?:'s| is)? up with|news|trending|latest|today|todays|happening|headlines?|stories|story|updates?|recent|recently|breaking|this week|announced|launch(?:ed|es)?)\b/;
const WHAT_IS = /^(?:what is|what are|what's|whats)\b/;

/**
 * -> { intent, usesNews, reply? }
 *    intent   : "greeting" | "explain" | "compare" | "summary" | "news"
 *    usesNews : true when the answer should be grounded in the news feed
 *    reply    : set only for small talk (answered without a model call)
 *
 * "Explain what an API is"          -> explain, usesNews false (general knowledge)
 * "Explain the latest NVIDIA news"  -> explain, usesNews true  (news + topic)
 * "Compare React and Vue"           -> compare, usesNews false
 * "Summarize today's news"          -> summary, usesNews true
 */
function classifyIntent(message) {
  const kind = casualKind(message);
  if (kind) return { intent: "greeting", usesNews: false, reply: CASUAL_REPLIES[kind] };

  const n = normalize(message);
  const newsy = NEWS_WORD.test(n);
  if (COMPARE.test(n)) return { intent: "compare", usesNews: newsy };
  if (SUMMARY.test(n)) return { intent: "summary", usesNews: true }; // a summary is of stories
  if (EXPLAIN_VERB.test(n)) return { intent: "explain", usesNews: newsy };
  if (newsy) return { intent: "news", usesNews: true };
  if (WHAT_IS.test(n)) return { intent: "explain", usesNews: false };
  return { intent: "news", usesNews: true };
}

/** Words that never identify a topic. Removing them is what stops "hello",
 * "today", "news" or "what's" from matching half the collection. */
const STOPWORDS = new Set((
  "about above after again also another any been before being between both bring could does doing done down each " +
  "from give have having here into just know like make many more most much need only other over please really " +
  "same show some such tell than that their them then there these they this those through today todays under " +
  "until very want were what whats when where which while will with would your latest news new recent recently " +
  "story stories update updates happening headline headlines trending summarize summarise summary recap explain " +
  "compare comparison versus hello thanks thank anything something everything " +
  "happened happen happens going gone said says shows showed gets getting latest top big major tell told"
).split(" "));

/** Topical keywords of a query: lowercase words that identify a subject. "ai"
 * is kept (2 letters) because it is a real topic here. */
function topicalKeywords(query) {
  const seen = new Set();
  // Short ALL-CAPS tokens the user typed (AMD, TCS, IBM) are tickers/acronyms,
  // so they count as topics even though they are only 3 letters.
  const acronyms = new Set((String(query || "").match(/\b[A-Z]{2,5}\b/g) || []).map((w) => w.toLowerCase()));
  return normalize(query)
    .replace(/'s\b/g, "")
    .split(" ")
    .filter((w) => (w.length > 3 || w === "ai" || acronyms.has(w)) && !STOPWORDS.has(w))
    .filter((w) => (seen.has(w) ? false : (seen.add(w), true)));
}

const escapeRe = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whole-word matcher for a topic term. Short terms ("ai", "amd") must match
 * the whole word (optionally plural/possessive) so "ai" can't hit "airport";
 * longer terms may carry a suffix ("nvidia" hits "nvidia's"). */
function termRegex(term) {
  const t = escapeRe(term);
  return term.length >= 5 ? new RegExp(`(?<![a-z0-9])${t}`, "i") : new RegExp(`(?<![a-z0-9])${t}(?:'s|s)?(?![a-z0-9])`, "i");
}

/**
 * Named entities the user typed (NVIDIA, OpenAI, Microsoft, AMD): ALL-CAPS
 * tokens, camel-case tokens, or capitalised words that are not the first word
 * of the message. Returned lowercase and restricted to real topical keywords.
 * They are what a specific question is ABOUT, so an article must mention one.
 */
function queryEntities(query) {
  const keywords = new Set(topicalKeywords(query));
  const tokens = String(query || "").replace(/'s\b/g, "").split(/[^A-Za-z0-9]+/).filter(Boolean);
  const out = [];
  tokens.forEach((tok, i) => {
    const lower = tok.toLowerCase();
    const isEntity =
      /^[A-Z]{2,5}$/.test(tok) || /^[a-z]+[A-Z]/.test(tok) || /^[A-Z][a-z0-9]*[A-Z]/.test(tok) || (i > 0 && /^[A-Z][a-z]/.test(tok));
    if (isEntity && keywords.has(lower) && !out.includes(lower)) out.push(lower);
  });
  return out;
}

/**
 * Is the query SPECIFIC (about a particular topic) or BROAD ("what's trending
 * today?")? Broad queries have no topical keyword and may use the latest
 * stories; specific ones never may.
 */
const isBroadQuery = (query) => topicalKeywords(query).length === 0;

/**
 * Rank candidate articles for a SPECIFIC query and drop the irrelevant ones.
 * Relevance is judged on title / description / summary / category only (never
 * the article body):
 *   - if the query names entities, an article must mention at least one;
 *   - otherwise it must mention every keyword (one or two keywords) or at least
 *     60% of them (more than two).
 * Score = keyword hits (title counts double); newest first on ties.
 */
function rankByKeywords(articles, keywords, entities = []) {
  const regs = keywords.map((kw) => [kw, termRegex(kw)]);
  const needed = entities.length ? 1 : keywords.length <= 2 ? keywords.length : Math.ceil(keywords.length * 0.6);
  const entitySet = new Set(entities);

  return articles
    .map((a) => {
      let score = 0, hits = 0, entityHits = 0;
      for (const [kw, re] of regs) {
        const inTitle = re.test(a.title || "");
        const inRest = re.test(a.description || "") || re.test(a.summary || "") || re.test(a.aiSummary || "") || re.test(a.category || "");
        if (inTitle || inRest) {
          hits++;
          if (entitySet.has(kw)) entityHits++;
          score += (inTitle ? 2 : 0) + (inRest ? 1 : 0);
        }
      }
      const relevant = entities.length ? entityHits >= needed : hits >= needed;
      return { a, score, relevant, t: new Date(a.publishedAt).getTime() || 0 };
    })
    .filter((x) => x.relevant && x.score > 0)
    .sort((x, y) => y.score - x.score || y.t - x.t)
    .map((x) => x.a);
}

module.exports = {
  CASUAL_REPLIES,
  casualKind,
  classifyIntent,
  topicalKeywords,
  queryEntities,
  isBroadQuery,
  termRegex,
  rankByKeywords,
};
