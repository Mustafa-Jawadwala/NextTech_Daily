const express = require("express");
const router = express.Router();

const indianMarket = require("../providers/indianMarket");
const finnhub = require("../providers/finnhub");
const articleRepository = require("../db/articleRepository");
const marketCache = require("../services/marketCache");

/**
 * Market page backend orchestrator. Combines three inputs — the Indian
 * market provider (Python sidecar wrapping the existing indian-market-mcp
 * source, PRIMARY and only Indian provider), Finnhub Account 2 (PRIMARY
 * and only global provider), and NextTechDaily's existing MongoDB article
 * repository — into the GET /api/market response.
 *
 * ARCHITECTURE IS FROZEN as of this audit/fix pass: no third market-data
 * provider and no additional fallback chain at this orchestration layer.
 * (indian-market-service/nse_client.py has its own already-approved
 * secondary data source internally, ported directly from the upstream
 * indian-market-mcp project — that lives entirely inside the sidecar and
 * is not a second provider from this file's point of view.) Neither
 * provider file touches MongoDB; only this file does, and only via
 * articleRepository as-is.
 *
 * SECTION-LEVEL FAILURE MODEL: every section is fetched through
 * marketCache.getOrCompute (TTL freshness + single-flight + stale-on-
 * failure) and wrapped in a small envelope:
 *   { status: "updated" | "not_updated", provider, mode?, updatedAt,
 *     message, data }
 * A provider failure never fails the whole /api/market response — it
 * degrades that one section (to its last-known-good value if still
 * within staleness, or to an empty/neutral value with a clear message
 * otherwise) while every other section is reported normally. Stale data
 * is always marked `mode: "stale_cache"` — never presented as current.
 *
 * MARKET NEWS: after auditing the existing indian-market-mcp source,
 * three of its four "news" tools (get_market_news, get_stock_news,
 * get_sector_news) are Google News RSS wrappers — exactly what the
 * project's original spec said should NOT replace the verified-news
 * layer ("Google News RSS ... may be used for discovery metadata ...
 * but do not replace the existing verified-news pipeline with Google
 * News"). The fourth (get_nse_announcements) is genuinely NSE-native
 * but was never part of the required data set and its live behavior is
 * unverified in this environment (see the accompanying audit report).
 * None of the four are wired here. `marketMovingNews` below is, and
 * remains, sourced only from NextTechDaily's own verified MongoDB
 * articles — consistent with the original spec, not a gap.
 */

const OVERVIEW_TTL = 60;
const TECH_WATCH_TTL = 60;
const SIGNALS_TTL = 120;
const NEWS_TTL = 90;
const WHY_MOVING_TTL = 90;

// Fixed, small, hand-picked symbol lists — deliberately not user-facing
// configuration, matching the "not a trading terminal" brief. Company
// names (used for matching article text) are common names, not a
// canonical registry.
const INDIAN_INDICES = ["NIFTY 50", "NIFTY BANK", "NIFTY IT"];
const INDIAN_TECH_SYMBOLS = ["TCS", "INFY", "HCLTECH", "WIPRO", "TECHM"];
// World (US-listed) technology stocks surfaced in the dedicated "World Tech
// Stocks" section. A deliberately small, curated set of major global tech
// names — not a user-facing watchlist. Every symbol is a valid Finnhub /quote
// ticker. GLOBAL_AI_SYMBOLS is a SUBSET of this list on purpose: the AI-watch
// brief is derived in-memory from the same quotes, so we never issue a second
// Finnhub request for an overlapping symbol (see getMarketData).
const GLOBAL_TECH_SYMBOLS = ["NVDA", "AAPL", "MSFT", "GOOGL", "AMZN", "META", "TSLA", "AVGO", "AMD", "ORCL"];
const GLOBAL_AI_SYMBOLS = ["NVDA", "MSFT", "GOOGL", "AMD"];

const SYMBOL_NAMES = {
  TCS: "Tata Consultancy",
  INFY: "Infosys",
  HCLTECH: "HCLTech",
  WIPRO: "Wipro",
  TECHM: "Tech Mahindra",
  AAPL: "Apple",
  MSFT: "Microsoft",
  GOOGL: "Alphabet",
  AMZN: "Amazon",
  AMD: "AMD",
  NVDA: "NVIDIA",
  META: "Meta",
  TSLA: "Tesla",
  AVGO: "Broadcom",
  ORCL: "Oracle",
};

const MOVER_THRESHOLD_PERCENT = 2; // |changePercent| at/above this counts as a "mover"
const CORRELATION_WINDOW_HOURS = 48; // how recent a verified article must be to count as "related"
const MARKET_MOVING_NEWS_LIMIT = 8;

// ---- Validation helpers (Part 7: never turn invalid data into 0) ----

/** Converts to a finite number, or null. Explicitly treats null/undefined/
 * "" /non-numeric strings as invalid rather than coercing to 0 — plain
 * `Number(x)` turns `null` into `0`, which is exactly the bug this
 * guards against (a genuinely missing price/percent must never look
 * like "unchanged"). */
function toNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** A price LEVEL (open, high, low, previous close) must be a positive finite
 * number. Providers can return 0 for "no data" (Finnhub does for e.g. a
 * halted/illiquid symbol), and a 0 level would render as a fake price —
 * so anything non-positive or non-numeric becomes null. */
function toPriceLevel(value) {
  const n = toNumber(value);
  return n !== null && n > 0 ? n : null;
}

/** The optional quote-detail fields shared by both providers' tech-watch
 * quotes. Values stay in the market's NATIVE currency (no conversion);
 * a field the provider doesn't supply is null, never 0. */
function quoteDetails(q) {
  return {
    open: toPriceLevel(q.open),
    dayHigh: toPriceLevel(q.dayHigh ?? q.high),
    dayLow: toPriceLevel(q.dayLow ?? q.low),
    previousClose: toPriceLevel(q.previousClose),
  };
}

function isValidMover(m) {
  return Boolean(m && m.symbol && toNumber(m.changePercent) !== null);
}

// ---- Envelope builder ----

async function section(key, ttlSeconds, provider, computeFn, emptyValue) {
  try {
    const { value, fresh, computedAt, error } = await marketCache.getOrCompute(key, ttlSeconds, computeFn);
    if (fresh) {
      return { status: "updated", provider, updatedAt: new Date(computedAt).toISOString(), message: null, data: value };
    }
    console.warn(`[NextTech Daily] Market section '${key}' falling back to stale cache: ${error}`);
    return {
      status: "not_updated",
      provider,
      mode: "stale_cache",
      updatedAt: new Date(computedAt).toISOString(),
      message: "Showing previous data. The latest update is currently unavailable.",
      data: value,
    };
  } catch (err) {
    console.warn(`[NextTech Daily] Market section '${key}' unavailable: ${err.message}`);
    return {
      status: "not_updated",
      provider,
      updatedAt: null,
      message: "Latest data is currently unavailable.",
      data: emptyValue,
    };
  }
}

// ---- Raw fetchers (throw on total failure; partial per-symbol misses are tolerated internally) ----

async function fetchIndianOverview() {
  const settled = await Promise.allSettled(INDIAN_INDICES.map((name) => indianMarket.getIndex(name)));
  const ok = settled
    .filter((r) => r.status === "fulfilled")
    .map((r) => ({ market: "IN", symbol: r.value.index, last: toNumber(r.value.last), change: toNumber(r.value.change), changePercent: toNumber(r.value.changePercent) }))
    .filter((m) => m.last !== null || m.changePercent !== null);
  if (ok.length === 0) throw new Error("all Indian indices unavailable");
  return ok;
}

async function fetchIndianTechWatch() {
  const settled = await Promise.allSettled(INDIAN_TECH_SYMBOLS.map((symbol) => indianMarket.getQuote(symbol)));
  const ok = settled
    .filter((r) => r.status === "fulfilled")
    .map((r) => ({
      market: "IN",
      symbol: r.value.symbol,
      price: toNumber(r.value.price),
      change: toNumber(r.value.change),
      changePercent: toNumber(r.value.changePercent),
      ...quoteDetails(r.value),
    }))
    .filter(isValidMover);
  if (ok.length === 0) throw new Error("all Indian tech quotes unavailable");
  return ok;
}

async function fetchGlobalQuotes(symbols) {
  const quotes = await finnhub.getQuotes(symbols);
  const ok = quotes
    .map((q) => ({ market: "US", symbol: q.symbol, price: toNumber(q.price), change: toNumber(q.change), changePercent: toNumber(q.changePercent), ...quoteDetails(q) }))
    .filter(isValidMover);
  if (ok.length === 0) throw new Error("all global quotes unavailable");
  return ok;
}

/**
 * Indian gainers/losers/sector performance. Field names for gainers/
 * losers are handled defensively (NSE's live-analysis-variations
 * response shape wasn't observable against live data in this sandbox —
 * see audit report Known Limitations). Sector performance is already
 * normalized on the Python side (indian-market-service/main.py).
 */
function normalizeIndianMover(item) {
  return {
    market: "IN",
    symbol: item.symbol || item.Symbol || null,
    price: toNumber(item.ltp ?? item.lastPrice ?? item.LTP),
    changePercent: toNumber(item.perChange ?? item.pChange ?? item.netPrice),
  };
}

async function fetchSignals() {
  const [gainersRaw, losersRaw, sectorsRaw] = await Promise.allSettled([
    indianMarket.getGainers(),
    indianMarket.getLosers(),
    indianMarket.getSectors(),
  ]);

  const gainers = gainersRaw.status === "fulfilled" && Array.isArray(gainersRaw.value)
    ? gainersRaw.value.map(normalizeIndianMover).filter(isValidMover)
    : [];
  const losers = losersRaw.status === "fulfilled" && Array.isArray(losersRaw.value)
    ? losersRaw.value.map(normalizeIndianMover).filter(isValidMover)
    : [];
  const sectors = sectorsRaw.status === "fulfilled" && Array.isArray(sectorsRaw.value)
    ? sectorsRaw.value.filter((s) => s && s.sector && toNumber(s.changePercent) !== null).map((s) => ({ ...s, changePercent: toNumber(s.changePercent), last: toNumber(s.last) }))
    : [];

  if (gainers.length === 0 && losers.length === 0 && sectors.length === 0) {
    throw new Error("gainers/losers/sector performance all unavailable");
  }
  return { topGainers: gainers, topLosers: losers, sectorPerformance: sectors };
}

/**
 * Market open/closed status. IN comes from the sidecar's best-effort
 * extraction of NSE's marketStatus payload (field names unverified live
 * — see audit report). US is left "unknown": Finnhub's confirmed-working
 * endpoint in this codebase is /quote only; a dedicated market-status
 * endpoint's availability on this account's plan is unverified, so it's
 * not guessed at. This one field is intentionally NOT put through the
 * full {status,provider,message,data} section() envelope — it's already
 * a plain two-value status by nature — but it DOES go through the same
 * cache (TTL + single-flight) as everything else, so it doesn't bypass
 * the "one upstream call per cache window, even under concurrency" rule
 * the other sections get for free via section().
 */
async function buildMarketStatus() {
  const status = { IN: "unknown", US: "unknown" };
  try {
    const { value: raw } = await marketCache.getOrCompute("market:status:in", OVERVIEW_TTL, () => indianMarket.getMarketStatus());
    const segments = Array.isArray(raw?.marketState) ? raw.marketState : Array.isArray(raw) ? raw : [];
    const equity = segments.find((s) => /capital|equity/i.test(s?.market || ""));
    const best = equity || segments[0];
    if (best?.marketStatus) status.IN = String(best.marketStatus).toLowerCase();
  } catch (err) {
    console.warn(`[NextTech Daily] Market status (IN) unavailable: ${err.message}`);
  }
  return status;
}

// ---- Verified articles (existing MongoDB layer, untouched) --------

async function getVerifiedArticles() {
  // A wider window than the news feed's default: Indian market coverage is
  // sparser than global-tech coverage, so a 100-item window can miss it.
  // 150 recent articles keeps the Mongo read cheap while giving the Indian
  // selection enough to work with.
  return articleRepository.getRecentArticles({ limit: 150 });
}

// A story earns a place in market-related news only with DEFENSIBLE
// evidence of a market/company relationship — never merely because it is
// recent or happens to sit in a "business"/"tech" category (an entertainment
// or sport story mis-filed under "business" is exactly the noise that gate
// let through). Two kinds of evidence count, both derived from data we
// already have, with no scoring or invented confidence:
//   1. it names a tracked company or its ticker — the SAME symbolsMentionedIn
//      mapping the rest of this file already uses, or
//   2. it uses an explicit market/exchange term (NSE, Nifty, IPO, "stock
//      market", …), matched with word boundaries so short tokens like "nse"
//      or "ipo" can't hit inside an unrelated word.
// A generic celebrity / sport / lifestyle story matches neither and is
// dropped. No AI relevance score, no confidence %, no "business == market".
const MARKET_TERM_PATTERNS = [
  /\bnse\b/,
  /\bbse\b/,
  /\bnifty\b/,
  /\bsensex\b/,
  /\bsebi\b/,
  /\bipo\b/,
  /\bdalal street\b/,
  /\bstock market\b/,
  /\bstock exchange\b/,
  /\bstock price\b/,
  /\bshare price\b/,
  /\bshares of\b/,
  /\bmarket cap\b/,
  /\bquarterly (results|earnings)\b/,
  /\binitial public offering\b/,
  /\bbombay stock exchange\b/,
  /\bnational stock exchange\b/,
];

function mentionsMarketTerm(article) {
  const haystack = articleText(article);
  return MARKET_TERM_PATTERNS.some((re) => re.test(haystack));
}

/** True only when an article has a defensible market/company relationship
 * (tracked symbol/company name OR an explicit market term). Used to gate
 * marketMovingNews so unrelated stories never appear as "market news". */
function isMarketRelevant(article) {
  return symbolsMentionedIn(article).length > 0 || mentionsMarketTerm(article);
}

function articleText(article) {
  return `${article.title || ""} ${article.description || ""} ${article.content || ""}`.toLowerCase();
}

function symbolsMentionedIn(article) {
  const haystack = articleText(article);
  return Object.entries(SYMBOL_NAMES)
    .filter(([symbol, name]) => haystack.includes(symbol.toLowerCase()) || haystack.includes(name.toLowerCase()))
    .map(([symbol]) => symbol);
}

/**
 * NOTE ON NAMING: this is intentionally still called `marketMovingNews`
 * at the API level (Part 11: keep the contract stable unless genuinely
 * necessary — nothing consumes this yet, but the key itself isn't worth
 * churning). What it actually is: recent, verified NextTechDaily
 * articles in market-relevant categories, ranked by trust score. It is
 * NOT proof that any of these articles moved anything — no correlation
 * with actual price movement happens here (that's whyIsItMoving's job,
 * separately, with its own cautious wording). Internally this is named
 * and documented as "related market coverage", not "market-moving", to
 * avoid the causal implication creeping into the implementation itself.
 */
function buildRelatedMarketCoverage(articles) {
  return articles
    .filter(isMarketRelevant)
    .sort((a, b) => (b.trust?.score ?? 0) - (a.trust?.score ?? 0) || new Date(b.publishedAt) - new Date(a.publishedAt))
    .slice(0, MARKET_MOVING_NEWS_LIMIT)
    .map((a) => ({
      articleId: a.id,
      title: a.title,
      source: a.source?.name || "Unknown Source",
      publishedAt: a.publishedAt,
      trust: a.trust || null,
      relatedSymbols: symbolsMentionedIn(a),
    }));
}
// Exported name kept for backward compatibility with earlier callers/tests.
const buildMarketMovingNews = buildRelatedMarketCoverage;

/* ---------------------------------------------------------------------------
   DEDICATED INDIAN vs GLOBAL market-news selection.
   ---------------------------------------------------------------------------
   The single "related market coverage" list above ranks purely by trust score
   and caps at 8, so higher-trust global-tech stories crowd out genuinely
   Indian market coverage (Moneycontrol/Livemint Sensex/Nifty pieces score
   lower and never reach the top 8). The Market page therefore looked "all
   global". The fix is NOT to rename that list — it is two separate, honestly-
   gated selections so each surface gets its own slots.

   Evidence rules (no AI score, no confidence %, no "business == market"):
   - A generic company-name mention is NOT enough on its own. A product/
     feature story that merely says "Apple" or "Microsoft" is excluded.
   - INDIAN: an explicit Indian market/regulator term (NSE, BSE, Nifty,
     Sensex, SEBI, RBI, Dalal Street, the Indian exchanges) — these are
     inherently market news — OR a tracked Indian company name together with
     a material financial/corporate event.
   - GLOBAL: a tracked global technology company (word-boundary matched, so
     "apple" can't hit inside another word) together with a material
     financial/corporate event ("earnings", "shares fall", "acquisition"…).
   ------------------------------------------------------------------------- */

// Material financial / corporate event vocabulary. Shared by both gates so a
// bare company or exchange mention in a non-financial story doesn't qualify.
const FINANCIAL_EVENT_PATTERNS = [
  /\bearnings\b/,
  /\bquarterly\b/,
  /\bresults\b/,
  /\brevenue\b/,
  /\bnet (profit|loss)\b/,
  /\bprofit\b/,
  /\bshare price\b/,
  /\bshares? of\b/,
  /\bshares?\b[^.]{0,20}\b(rise|rises|rose|fell|fall|falls|jump|jumps|slump|slumps|surge|surges|drop|drops|gain|gains|crash|crashes|tank|tanks|plunge|plunges|slide|slides|rally|rallies|soar|soars|sink|sinks)\b/,
  /\bstock\b[^.]{0,20}\b(rise|rises|rose|fell|fall|falls|price|surge|drop|drops|jump|rally|higher|lower)\b/,
  /\bipo\b/,
  /\blisting\b/,
  /\bacquisition\b/,
  /\bacquires?\b/,
  /\bmerger\b/,
  /\bstake\b/,
  /\bmarket cap\b/,
  /\bvaluation\b/,
  /\bdividend\b/,
  /\bbuyback\b/,
  /\bguidance\b/,
  /\b(order|contract) win\b/,
];

// Indian market/regulator terms — inherently market news, no extra event
// term required (a Sensex/Nifty/SEBI headline IS market coverage).
const INDIAN_MARKET_TERM_PATTERNS = [
  /\bnse\b/,
  /\bbse\b/,
  /\bnifty\b/,
  /\bsensex\b/,
  /\bsebi\b/,
  /\brbi\b/,
  /\bdalal street\b/,
  /\bbombay stock exchange\b/,
  /\bnational stock exchange\b/,
];

// Tracked Indian companies (ticker + common name), word-boundary matched.
const INDIAN_COMPANY_PATTERNS = [
  /\btcs\b/, /\btata consultancy\b/,
  /\binfosys\b/, /\binfy\b/,
  /\bhcltech\b/, /\bhcl tech(nologies)?\b/,
  /\bwipro\b/,
  /\btech mahindra\b/, /\btechm\b/,
];

// Tracked global technology companies (ticker + common name), word-boundary
// matched so "apple" can't match inside "pineapple"/"World Lung Day".
const GLOBAL_COMPANY_PATTERNS = [
  /\bapple\b/, /\baapl\b/,
  /\bmicrosoft\b/, /\bmsft\b/,
  /\balphabet\b/, /\bgoogle\b/, /\bgoogl\b/,
  /\bamazon\b/, /\bamzn\b/,
  /\bamd\b/,
  /\bnvidia\b/, /\bnvda\b/,
];

function anyMatch(patterns, haystack) {
  return patterns.some((re) => re.test(haystack));
}

// News relevance is judged on the HEADLINE (title + description) only, never
// the full body. Verified reason: many sources (Moneycontrol, tech blogs)
// carry market tickers, "shares"/"stock" widgets and related-links boilerplate
// in `content`, which made unrelated stories (a NASA-comet piece, product
// write-ups) match on body chrome rather than what the story is about. The
// title + standfirst are editorial and describe the actual story, so gating on
// them is both more precise and more honest. (`source.country` was evaluated
// as an Indian signal and rejected — it is inconsistently populated: Indian
// outlets like Moneycontrol are not reliably tagged INDIA.)
function articleHeadline(article) {
  return `${article.title || ""} ${article.description || ""}`.toLowerCase();
}

function hasFinancialEvent(article) {
  return anyMatch(FINANCIAL_EVENT_PATTERNS, articleHeadline(article));
}

/** A story is Indian market news when its headline names an Indian market/
 * regulator term (inherently market coverage) OR a tracked Indian company
 * alongside a material financial/corporate event. A company name alone is not
 * enough. */
function isIndianMarketNews(article) {
  const haystack = articleHeadline(article);
  if (anyMatch(INDIAN_MARKET_TERM_PATTERNS, haystack)) return true;
  return anyMatch(INDIAN_COMPANY_PATTERNS, haystack) && hasFinancialEvent(article);
}

/** A story is global technology/market news when its headline names a tracked
 * global technology company AND carries a material financial/corporate event —
 * never on a bare product/feature mention. */
function isGlobalMarketNews(article) {
  return anyMatch(GLOBAL_COMPANY_PATTERNS, articleHeadline(article)) && hasFinancialEvent(article);
}

function toNewsItem(a) {
  return {
    articleId: a.id,
    title: a.title,
    source: a.source?.name || "Unknown Source",
    publishedAt: a.publishedAt,
    trust: a.trust || null,
    relatedSymbols: symbolsMentionedIn(a),
  };
}

function rankNews(articles, limit) {
  return [...articles]
    .sort((a, b) => (b.trust?.score ?? 0) - (a.trust?.score ?? 0) || new Date(b.publishedAt) - new Date(a.publishedAt))
    .slice(0, limit)
    .map(toNewsItem);
}

const INDIAN_NEWS_LIMIT = 6;
const GLOBAL_NEWS_LIMIT = 6;

/** Indian market news only. Empty (honest) when nothing qualifies — never
 * padded with unrelated stories. */
function buildIndianMarketNews(articles) {
  return rankNews(articles.filter(isIndianMarketNews), INDIAN_NEWS_LIMIT);
}

/** Global technology/market news only, excluding anything already selected as
 * Indian so a story appears in one section, not both. */
function buildGlobalMarketNews(articles, indianItems = []) {
  const indianIds = new Set(indianItems.map((n) => n.articleId));
  return rankNews(
    articles.filter((a) => !indianIds.has(a.id) && isGlobalMarketNews(a)),
    GLOBAL_NEWS_LIMIT
  );
}

/* ---------------------------------------------------------------------------
   WHY IS IT MOVING — relevance gate.
   ---------------------------------------------------------------------------
   Correlation only, never causation. A mover is anything at/above
   MOVER_THRESHOLD_PERCENT. A verified article may be shown as a POSSIBLE
   CATALYST only when it is *about a material event at that company* — a bare
   mention is not evidence. (The previous implementation substring-matched the
   symbol / company name against title + description + full body, so an article
   that merely listed "NVIDIA" anywhere was attached to NVIDIA's move.)

   The gate is deterministic and LLM-free. It reads the HEADLINE and the
   DESCRIPTION only — the body is never consulted, because bodies carry
   related-links / ticker-widget boilerplate (see articleHeadline above).

   Scoring (all-or-nothing per rule, easy to reason about):
     +2  the headline names the company/ticker as a subject        (titleSubject)
     +3  ...and a material-event term sits in the SAME clause       (titleEvent)
     +3  a description sentence names the company AND carries an
         event term                                                 (descEvent)
   An article qualifies at >= MIN_RELEVANCE_SCORE (5). That means either
     • headline names the company + event in the same clause   (2+3), or
     • headline names the company + the description sentence
       carries the event                                       (2+3).
   A description-only mention (3), a headline mention with no event (2), or a
   body-only mention (0) never qualifies. Recency only ORDERS qualifying
   articles; it cannot lift a weak one over the line.

   "Clause" = the headline split on punctuation and contrast words (while,
   whereas, although, but, …), so "OpenAI raises funding while NVIDIA is
   mentioned as a partner" puts NVIDIA in a different clause from "funding".

   A clause/sentence is VETOED (its points don't count) when it is a passing
   mention rather than a company event:
     • incidental/comparison cue: mentioned, among, including, such as,
       alongside, compares, versus, rivals, competes, "as … partner" …
     • a list of >= 3 tracked companies ("Apple, Microsoft and NVIDIA …")
     • two tracked companies joined by "and"/"&"/"," with no pair event
       (deal, partnership, merger, acquires, lawsuit …) — a co-listing.
   ------------------------------------------------------------------------- */

const MIN_RELEVANCE_SCORE = 5;
const RELEVANCE_SCORES = { titleSubject: 2, titleEvent: 3, descEvent: 3 };
const WHY_MOVING_ARTICLE_LIMIT = 3;
const RECENT_BONUS_HOURS = 12; // ordering tie-break only, never part of the gate

// Extra common names per symbol (beyond SYMBOL_NAMES). Matching is on word
// boundaries, never raw substrings.
const COMPANY_ALIASES = {
  GOOGL: ["Alphabet", "Google"],
  TCS: ["Tata Consultancy Services", "Tata Consultancy"],
  HCLTECH: ["HCL Technologies", "HCL Tech"],
  META: ["Meta Platforms"],
};
// Names that are also ordinary English words: only matched when written as a
// proper noun (Capitalised or ALL CAPS), so "an apple a day" / "meta tags"
// can't match.
const COMMON_WORD_NAMES = new Set(["apple", "meta", "oracle", "amazon", "alphabet"]);

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Compile one regex for a name, bounded so it can't hit inside a longer word
 * ("AMD" in "AMDOCS", "Meta" in "Metal") or a hyphenated compound
 * ("meta-analysis"). Possessives ("NVIDIA's") still match. */
function nameRegex(name, { caseSensitiveTicker = false } = {}) {
  const body = escapeRegExp(name).replace(/\\ /g, "\\s+");
  const guard = (inner, flags) => new RegExp(`(?<![A-Za-z0-9_-])(?:${inner})(?![A-Za-z0-9_-])`, flags);
  if (caseSensitiveTicker) return guard(body, ""); // tickers: exact UPPERCASE token only
  if (COMMON_WORD_NAMES.has(name.toLowerCase())) {
    const cap = name.charAt(0).toUpperCase() + name.slice(1).toLowerCase();
    return guard(`${cap}|${name.toUpperCase()}`, "");
  }
  return guard(body, "i");
}

/** symbol -> RegExp[] (ticker token + company names + aliases). Built lazily
 * and cached; unknown symbols (e.g. an NSE gainer) match on the ticker token
 * alone. */
const _matcherCache = new Map();
function matchersFor(symbol) {
  if (_matcherCache.has(symbol)) return _matcherCache.get(symbol);
  const names = [SYMBOL_NAMES[symbol], ...(COMPANY_ALIASES[symbol] || [])].filter(Boolean);
  const list = [nameRegex(symbol, { caseSensitiveTicker: true }), ...names.map((n) => nameRegex(n))];
  _matcherCache.set(symbol, list);
  return list;
}

function mentionsSymbol(text, symbol) {
  return matchersFor(symbol).some((re) => re.test(text));
}

/** Distinct TRACKED companies named in a text (used for list/co-listing vetoes). */
function trackedCompaniesIn(text) {
  return Object.keys(SYMBOL_NAMES).filter((sym) => mentionsSymbol(text, sym));
}

// Material business / financial / market event vocabulary. Deliberately a
// short, readable list of word-bounded patterns — NOT a giant keyword dump —
// and it is only ever tested INSIDE the same clause/sentence as the company.
const MATERIAL_EVENT_PATTERNS = [
  /\b(earnings|revenues?|profits?|losses|net loss|results|quarterly|quarter|q[1-4]|annual results)\b/i,
  /\b(guidance|forecasts?|outlook|sales|growth|decline[sd]?)\b/i,
  /\b(beats?|misses|tops|record)\b/i,
  /\b(shares?|stock|stocks|share price|stock price|market cap|valuation)\b/i,
  /\b(surges?|soars?|plunges?|tumbles?|slumps?|jumps?|sinks?|tanks?|crash(?:es)?)\b/i,
  /\b(dividends?|buybacks?)\b/i,
  /\b(acquisitions?|acquires?|acquired|merger|merges?|takeover|stake)\b/i,
  /\b(invests?|investments?|funding|raises? \$|investors?)\b/i,
  /\b(lawsuits?|sues?|sued|fined?|fines|probe|antitrust|regulators?|regulatory|ban(?:s|ned)?|settlement)\b/i,
  /\b(approval|approves?|approved|clears?|cleared)\b/i,
  /\b(announces?|unveils?|launch(?:es|ed)?|introduces?|releases?|ships?)\b/i,
  /\b(contracts?|deals?|partnerships?|agreements?|signs)\b/i,
  /\b(restructuring|layoffs?|lays off|job cuts|steps? down|resigns?|appoints?|names new)\b/i,
  /\b(downgrades?|downgraded|upgrades?|upgraded|analysts?|price target|target price)\b/i,
];

function hasMaterialEvent(text) {
  return MATERIAL_EVENT_PATTERNS.some((re) => re.test(text));
}

// Cues that a company is named in passing / for comparison, not as the subject.
const INCIDENTAL_CUE =
  /\b(mentioned|mentions|among|including|such as|along with|alongside|as one of|compar(?:es|ed|ing|ison)|versus|vs\.?|rivals?|competes?|competing|competitors?)\b|\bas an? (?:\w+ )?partner\b/i;

// An event that genuinely involves BOTH named companies (so "X and Y" is not
// merely a co-listing).
const PAIR_EVENT = /\b(deal|partnership|merger|merges?|acquires?|acquisition|lawsuit|sues?|sued|contract|agreement|collaborat\w*|teams? up)\b/i;

const CLAUSE_SPLIT = /[;:,|\u2014\u2013]|\s-\s|\b(?:while|whereas|although|though|but)\b/i;

function splitClauses(text) {
  return String(text || "").split(CLAUSE_SPLIT).map((c) => c.trim()).filter(Boolean);
}

function splitSentences(text) {
  return String(text || "").split(/(?<=[.!?])\s+|;/).map((c) => c.trim()).filter(Boolean);
}

/** A segment that names companies only in passing: an incidental/comparison
 * cue, a list of 3+ tracked companies, or two tracked companies co-listed
 * with no event that actually involves both. */
function isPassingMention(segment) {
  if (INCIDENTAL_CUE.test(segment)) return true;
  const n = trackedCompaniesIn(segment).length;
  return n >= 3 || (n === 2 && !PAIR_EVENT.test(segment));
}

/** True when `segment` names `symbol` as the subject of a material event:
 * the company is there, an event term is there, and it is not a passing
 * mention (cue / list / bare co-listing). */
function segmentIsCompanyEvent(segment, symbol) {
  return mentionsSymbol(segment, symbol) && hasMaterialEvent(segment) && !isPassingMention(segment);
}

/** Points for one article vs one symbol, plus a human-readable reason list
 * (handy in tests and logs). Body/content is intentionally never read. */
function scoreArticleForSymbol(article, symbol) {
  const title = String(article.title || "");
  const description = String(article.description || "");
  const reasons = [];
  let score = 0;

  const titleClauses = splitClauses(title);
  // The headline "names the company as a subject" only if some clause names it
  // without being a passing-mention clause.
  const subjectClauses = titleClauses.filter((c) => mentionsSymbol(c, symbol) && !isPassingMention(c));
  if (subjectClauses.length > 0) {
    score += RELEVANCE_SCORES.titleSubject; reasons.push("headline names company");
    if (titleClauses.some((c) => segmentIsCompanyEvent(c, symbol))) {
      score += RELEVANCE_SCORES.titleEvent; reasons.push("headline event in same clause");
    }
  }
  if (splitSentences(description).some((sent) => segmentIsCompanyEvent(sent, symbol))) {
    score += RELEVANCE_SCORES.descEvent; reasons.push("description event sentence");
  }
  return { score, reasons };
}

/** Deterministic gate: is this article a plausible catalyst for `symbol`? */
function isRelevantCatalyst(article, symbol) {
  return scoreArticleForSymbol(article, symbol).score >= MIN_RELEVANCE_SCORE;
}

/**
 * MATCHED-ONLY: a mover is included ONLY when at least one recent verified
 * article passes the relevance gate. Movers with no qualifying article are
 * dropped entirely (no hollow "no coverage" row, no generic/latest-news
 * filler) — absence from this list IS the "no relevant catalyst found" state.
 * Output wording stays "related / possible" — never "caused by". The 48-hour
 * recency window is unchanged (no per-mover movement timestamp exists, so
 * article recency remains an approximation). Each surviving mover carries
 * `relatedArticleIds` (unchanged, for compatibility) and `relatedArticles`.
 * A symbol surfaced by several mover sources is deduped to its single
 * largest-magnitude move.
 */
function buildWhyIsItMoving(movers, articles) {
  const now = Date.now();
  const windowMs = CORRELATION_WINDOW_HOURS * 60 * 60 * 1000;
  const recentBonusMs = RECENT_BONUS_HOURS * 60 * 60 * 1000;
  const recentArticles = articles.filter((a) => {
    const t = new Date(a.publishedAt).getTime();
    return Number.isFinite(t) && now - t <= windowMs;
  });

  const bySymbol = new Map();
  for (const m of movers) {
    if (!isValidMover(m) || Math.abs(toNumber(m.changePercent)) < MOVER_THRESHOLD_PERCENT) continue;
    const prev = bySymbol.get(m.symbol);
    if (!prev || Math.abs(toNumber(m.changePercent)) > Math.abs(toNumber(prev.changePercent))) {
      bySymbol.set(m.symbol, m);
    }
  }

  return Array.from(bySymbol.values())
    .map((mover) => {
      const matches = recentArticles
        .map((a) => {
          const { score } = scoreArticleForSymbol(a, mover.symbol);
          const t = new Date(a.publishedAt).getTime();
          return { a, score, t, rank: score + (now - t <= recentBonusMs ? 1 : 0) };
        })
        .filter((x) => x.score >= MIN_RELEVANCE_SCORE)
        .sort((x, y) => y.rank - x.rank || y.t - x.t)
        .slice(0, WHY_MOVING_ARTICLE_LIMIT)
        .map((x) => x.a);

      if (matches.length === 0) return null;

      return {
        market: mover.market,
        symbol: mover.symbol,
        changePercent: toNumber(mover.changePercent),
        note: "Related verified news found — not confirmed as the cause of this move.",
        relatedArticleIds: matches.map((a) => a.id),
        relatedArticles: matches.map((a) => ({
          articleId: a.id,
          title: a.title,
          source: a.source?.name || "Unknown Source",
          publishedAt: a.publishedAt,
        })),
      };
    })
    .filter(Boolean);
}

// ---- Orchestration --------------------------------------------------

async function getMarketData() {
  // PERF / Finnhub efficiency: all global tech quotes are fetched EXACTLY ONCE,
  // via the techwatch:us section. The AI-watch brief is derived in-memory from
  // those same quotes (GLOBAL_AI_SYMBOLS ⊆ GLOBAL_TECH_SYMBOLS), so there is no
  // second Finnhub round-trip and no symbol is ever requested twice. The old
  // overview:us (SPY/QQQ ETF proxies) and its separate aiwatch:us fetch were
  // removed: nothing on the Market page or MarketPulse consumed index proxies,
  // and the duplicate aiwatch fetch overlapped techwatch symbols for no gain.
  //
  // Every independent section is fetched in ONE parallel wave. Only
  // whyIsItMoving stays sequential (below) because it genuinely consumes the
  // movers + news produced by this wave, and it is an in-memory computation
  // (no upstream call), so it costs milliseconds.
  const [marketStatus, overviewIn, techWatchIn, techWatchUs, signals, newsSection] = await Promise.all([
    buildMarketStatus(),
    section("market:overview:in", OVERVIEW_TTL, "mcp", fetchIndianOverview, []),
    section("market:techwatch:in", TECH_WATCH_TTL, "mcp", fetchIndianTechWatch, []),
    section("market:techwatch:us", TECH_WATCH_TTL, "finnhub-account-2", () => fetchGlobalQuotes(GLOBAL_TECH_SYMBOLS), []),
    section("market:signals:in", SIGNALS_TTL, "mcp", fetchSignals, { topGainers: [], topLosers: [], sectorPerformance: [] }),
    section("market:news", NEWS_TTL, "mongodb", getVerifiedArticles, []),
  ]);

  // AI Watch is derived from the already-fetched world-tech quotes — no extra
  // Finnhub call. It inherits the techwatch:us envelope so its updated/stale/
  // unavailable status (which MarketPulse checks) reflects the real quote fetch.
  const aiData = techWatchUs.data.filter((q) => GLOBAL_AI_SYMBOLS.includes(q.symbol));
  const aiMovers = [...aiData].sort((a, b) => Math.abs(toNumber(b.changePercent) ?? 0) - Math.abs(toNumber(a.changePercent) ?? 0));
  const topAiMover = aiMovers[0];
  // Deterministic, template-based sentence — NOT Gemini-generated (see
  // module docstring / audit report Part 12). Never labeled as "AI-
  // generated analysis" anywhere in this response.
  const aiBrief = topAiMover
    ? `${SYMBOL_NAMES[topAiMover.symbol] || topAiMover.symbol} led AI-related movers today, ${
        toNumber(topAiMover.changePercent) >= 0 ? "up" : "down"
      } ${Math.abs(toNumber(topAiMover.changePercent) ?? 0).toFixed(2)}%.`
    : "No AI-related mover data available right now.";

  const techWatch = {
    in: techWatchIn,
    us: techWatchUs,
  };

  const allMovers = [
    ...techWatchIn.data,
    ...techWatchUs.data,
    ...signals.data.topGainers,
    ...signals.data.topLosers,
    ...overviewIn.data,
  ];

  const whyIsItMoving = await section(
    "market:whyisitmoving",
    WHY_MOVING_TTL,
    "market-service",
    async () => buildWhyIsItMoving(allMovers, newsSection.data),
    []
  );

  // Indian market-news selection (honest, gated — empty when nothing qualifies).
  const indianNews = buildIndianMarketNews(newsSection.data);

  return {
    generatedAt: new Date().toISOString(),
    marketStatus,
    overview: { indices: { in: overviewIn } },
    techWatch,
    aiWatch: { ...techWatchUs, data: { brief: aiBrief, movers: aiMovers } },
    signals,
    whyIsItMoving,
    // Dedicated Indian market-news surface; carries the section envelope
    // (status/mode/updatedAt) from the shared news fetch so the frontend keeps
    // its updated/stale/unavailable handling.
    indianMarketNews: { ...newsSection, data: indianNews },
    // Kept for backward compatibility with earlier callers/tests; consumed by
    // the dashboard MarketPulse rail.
    marketMovingNews: { ...newsSection, data: buildRelatedMarketCoverage(newsSection.data) },
  };
}

router.get("/", async (req, res) => {
  try {
    const data = await getMarketData();
    res.json(data);
  } catch (err) {
    console.error("[Market API] Error:", err.message);
    res.status(500).json({ success: false, error: "Market data unavailable" });
  }
});

module.exports = router;