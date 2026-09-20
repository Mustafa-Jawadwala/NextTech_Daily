const indianMarket = require("../providers/indianMarket");
const finnhub = require("../providers/finnhub");
const articleRepository = require("../db/articleRepository");
const marketCache = require("./marketCache");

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
const AI_WATCH_TTL = 60;
const NEWS_TTL = 90;
const WHY_MOVING_TTL = 90;

// Fixed, small, hand-picked symbol lists — deliberately not user-facing
// configuration, matching the "not a trading terminal" brief. Company
// names (used for matching article text) are common names, not a
// canonical registry.
const INDIAN_INDICES = ["NIFTY 50", "NIFTY BANK", "NIFTY IT"];
const INDIAN_TECH_SYMBOLS = ["TCS", "INFY", "HCLTECH", "WIPRO", "TECHM"];
const GLOBAL_TECH_SYMBOLS = ["AAPL", "MSFT", "GOOGL", "AMZN", "AMD"];
const GLOBAL_AI_SYMBOLS = ["NVDA", "MSFT", "GOOGL", "AMD"];
// ETF proxies, not raw indices — see architecture report §9: a dedicated
// Finnhub index endpoint's availability on this account's plan is
// unverified, and Sensex/BSE is out of scope entirely (the integrated
// indian-market-mcp source doesn't implement BSE — see audit report).
const GLOBAL_INDEX_PROXIES = ["SPY", "QQQ"];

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
    .map((r) => ({ market: "IN", symbol: r.value.index, last: toNumber(r.value.last), changePercent: toNumber(r.value.changePercent) }))
    .filter((m) => m.last !== null || m.changePercent !== null);
  if (ok.length === 0) throw new Error("all Indian indices unavailable");
  return ok;
}

async function fetchGlobalOverview() {
  const quotes = await finnhub.getQuotes(GLOBAL_INDEX_PROXIES);
  const ok = quotes
    .map((q) => ({ market: "US", symbol: q.symbol, last: toNumber(q.price), changePercent: toNumber(q.changePercent) }))
    .filter((m) => m.last !== null || m.changePercent !== null);
  if (ok.length === 0) throw new Error("all global index proxies unavailable");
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
    }))
    .filter(isValidMover);
  if (ok.length === 0) throw new Error("all Indian tech quotes unavailable");
  return ok;
}

async function fetchGlobalQuotes(symbols) {
  const quotes = await finnhub.getQuotes(symbols);
  const ok = quotes
    .map((q) => ({ market: "US", symbol: q.symbol, price: toNumber(q.price), change: toNumber(q.change), changePercent: toNumber(q.changePercent) }))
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
  return articleRepository.getRecentArticles({ limit: 100 });
}

const MARKET_CATEGORIES = new Set(["business", "tech", "ai"]);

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
    .filter((a) => MARKET_CATEGORIES.has(a.category))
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

/**
 * Correlation only, never causation. A mover is anything at/above
 * MOVER_THRESHOLD_PERCENT; a "match" is a verified article published
 * within CORRELATION_WINDOW_HOURS whose text mentions the symbol or its
 * known company name. There is no per-mover movement timestamp
 * available from either provider (a quote is "now vs previous close",
 * not a timestamped tick), so recency-of-article is used as the
 * time-window proxy — an approximation, not an exact timestamp match,
 * and the wording below reflects that: "related" / "possible drivers",
 * never "caused by" / "because of".
 */
function buildWhyIsItMoving(movers, articles) {
  const now = Date.now();
  const windowMs = CORRELATION_WINDOW_HOURS * 60 * 60 * 1000;
  const recentArticles = articles.filter((a) => {
    const t = new Date(a.publishedAt).getTime();
    return Number.isFinite(t) && now - t <= windowMs;
  });

  return movers
    .filter((m) => isValidMover(m) && Math.abs(toNumber(m.changePercent)) >= MOVER_THRESHOLD_PERCENT)
    .map((mover) => {
      const names = [mover.symbol, SYMBOL_NAMES[mover.symbol]].filter(Boolean).map((s) => s.toLowerCase());
      const matches = recentArticles
        .filter((a) => {
          const haystack = articleText(a);
          return names.some((n) => haystack.includes(n));
        })
        .slice(0, 3);

      return {
        market: mover.market,
        symbol: mover.symbol,
        changePercent: toNumber(mover.changePercent),
        note:
          matches.length > 0
            ? "Related verified news found — not confirmed as the cause of this move."
            : "Possible drivers: no matching verified coverage found yet.",
        relatedArticleIds: matches.map((a) => a.id),
      };
    });
}

// ---- Orchestration --------------------------------------------------

async function getMarketData() {
  const globalSymbols = Array.from(new Set([...GLOBAL_TECH_SYMBOLS, ...GLOBAL_AI_SYMBOLS]));

  const [marketStatus, overviewIn, overviewUs, techWatchIn, techWatchUs, signals, newsSection] = await Promise.all([
    buildMarketStatus(),
    section("market:overview:in", OVERVIEW_TTL, "mcp", fetchIndianOverview, []),
    section("market:overview:us", OVERVIEW_TTL, "finnhub-account-2", fetchGlobalOverview, []),
    section("market:techwatch:in", TECH_WATCH_TTL, "mcp", fetchIndianTechWatch, []),
    section("market:techwatch:us", TECH_WATCH_TTL, "finnhub-account-2", () => fetchGlobalQuotes(GLOBAL_TECH_SYMBOLS), []),
    section("market:signals:in", SIGNALS_TTL, "mcp", fetchSignals, { topGainers: [], topLosers: [], sectorPerformance: [] }),
    section("market:news", NEWS_TTL, "mongodb", getVerifiedArticles, []),
  ]);

  // AI Watch depends on a second global-quotes fetch (AI symbol set
  // overlaps but isn't identical to the tech-watch set); cached under
  // its own key so it doesn't duplicate the techWatch:us fetch's cache
  // entry, but the underlying Finnhub calls for shared symbols (MSFT,
  // GOOGL, AMD) still land within the same TTL window in practice.
  const aiWatchSection = await section(
    "market:aiwatch:us",
    AI_WATCH_TTL,
    "finnhub-account-2",
    () => fetchGlobalQuotes(globalSymbols).then((all) => all.filter((q) => GLOBAL_AI_SYMBOLS.includes(q.symbol))),
    []
  );

  const aiMovers = [...aiWatchSection.data].sort((a, b) => Math.abs(toNumber(b.changePercent) ?? 0) - Math.abs(toNumber(a.changePercent) ?? 0));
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
    ...overviewUs.data,
  ];

  const whyIsItMoving = await section(
    "market:whyisitmoving",
    WHY_MOVING_TTL,
    "market-service",
    async () => buildWhyIsItMoving(allMovers, newsSection.data),
    []
  );

  return {
    generatedAt: new Date().toISOString(),
    marketStatus,
    overview: { indices: { in: overviewIn, us: overviewUs } },
    techWatch,
    aiWatch: { ...aiWatchSection, data: { brief: aiBrief, movers: aiMovers } },
    signals,
    whyIsItMoving,
    marketMovingNews: { ...newsSection, data: buildRelatedMarketCoverage(newsSection.data) },
  };
}

module.exports = {
  getMarketData,
  // Exported for testing (server/tests/*.test.js) — pure functions, no I/O.
  toNumber,
  isValidMover,
  normalizeIndianMover,
  buildMarketMovingNews,
  buildRelatedMarketCoverage,
  buildWhyIsItMoving,
  symbolsMentionedIn,
  section,
  SYMBOL_NAMES,
  MOVER_THRESHOLD_PERCENT,
  CORRELATION_WINDOW_HOURS,
};
