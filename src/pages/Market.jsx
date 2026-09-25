import { useState } from "react";
import { Link } from "react-router-dom";
import AppLayout from "../components/AppLayout";
import Icon from "../components/Icon";
import TrustBadge from "../components/TrustBadge";
import { useMarket } from "../hooks/useMarket";
import { timeAgo } from "../lib/utils";

const CHAT_INTRO = [
  { from: "ai", text: "Ask me why an Indian stock moved today, or how a headline connects to the market." },
];

// Friendly display names for the Indian technology stocks the page tracks.
// Presentation only — the numbers still come straight from /api/market.
const TECH_NAMES = {
  TCS: "TCS",
  INFY: "Infosys",
  HCLTECH: "HCLTech",
  WIPRO: "Wipro",
  TECHM: "Tech Mahindra",
};

// Friendly names for the major global technology stocks shown as supporting
// context. Same rule: labels only, values come straight from techWatch.us.
const GLOBAL_TECH_NAMES = {
  AAPL: "Apple",
  MSFT: "Microsoft",
  GOOGL: "Alphabet",
  GOOG: "Alphabet",
  AMZN: "Amazon",
  NVDA: "NVIDIA",
  AMD: "AMD",
};

/* ---------------------------------------------------------------------------
   Display helpers. A missing number is NEVER coerced to 0 — an absent price or
   percent renders as "—", so a gap in the feed can't masquerade as "unchanged".
   Everything shown comes from the /api/market response; nothing is invented.
   ------------------------------------------------------------------------- */
const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const fmtPrice = (v) => (isNum(v) ? v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "—");
const fmtChange = (v) => (isNum(v) ? `${v >= 0 ? "+" : ""}${v.toFixed(2)}` : "—");
const fmtPct = (v) => (isNum(v) ? `${v >= 0 ? "+" : ""}${v.toFixed(2)}%` : "—");
const dirClass = (v) => (!isNum(v) ? "" : v >= 0 ? "is-up" : "is-down");

/**
 * Resolve a per-section envelope into one of four honest render states:
 *   "data"        — fresh, has usable content
 *   "empty"       — fresh, but genuinely nothing to report
 *   "stale"       — served from last-known-good values
 *   "unavailable" — upstream down and no usable cache
 */
function sectionState(section) {
  if (!section) return "unavailable";
  const hasData = Array.isArray(section.data) ? section.data.length > 0 : Boolean(section.data);
  if (section.status === "updated") return hasData ? "data" : "empty";
  if (section.mode === "stale_cache" && hasData) return "stale";
  return "unavailable";
}

function statusChip(value) {
  const v = String(value || "").toLowerCase();
  if (v.includes("open")) return { label: "Market open", cls: "is-open", known: true };
  if (v.includes("close")) return { label: "Market closed", cls: "is-closed", known: true };
  return { label: "", cls: "is-unknown", known: false };
}

/* ---- small presentational primitives ---- */

function Unavailable({ message }) {
  return (
    <p className="market-note market-note--muted">
      <Icon name="cloud-off" /> {message || "Live data is currently unavailable."}
    </p>
  );
}

function StaleNote() {
  return (
    <p className="market-note market-note--stale">
      <Icon name="history" /> Showing the last known values — a fresh update is currently unavailable.
    </p>
  );
}

/**
 * Editorial section shell that honours the envelope render-state. `helper` is a
 * short one-line guide; `emptyMessage` is the honest "nothing notable" copy.
 */
function Section({ title, helper, section, emptyMessage, children }) {
  const state = section ? sectionState(section) : "data";
  return (
    <section className="market-section">
      <div className="market-section__head">
        <h2 className="market-section__title">{title}</h2>
        {helper && <p className="market-section__helper">{helper}</p>}
      </div>
      {state === "unavailable" && <Unavailable message={section?.message} />}
      {state === "empty" && <Unavailable message={emptyMessage || "Nothing notable to report right now."} />}
      {(state === "data" || state === "stale") && children}
      {state === "stale" && <StaleNote />}
    </section>
  );
}

// An index tile for Market Today: label, current value, absolute change + %.
function IndexCard({ row }) {
  return (
    <div className="market-index-card">
      <span className="market-index-card__label">{row.symbol}</span>
      <span className="market-index-card__value">{fmtPrice(row.last)}</span>
      <span className={`market-index-card__chg ${dirClass(row.changePercent)}`}>
        {isNum(row.changePercent) && (
          <Icon name={row.changePercent >= 0 ? "trending-up" : "trending-down"} />
        )}
        {fmtChange(row.change)} ({fmtPct(row.changePercent)})
      </span>
    </div>
  );
}

// A compact row list for movers / stocks. Rows without a symbol + usable
// percent are dropped rather than shown as a fake 0. `nameMap` supplies the
// friendly label when `withName` is set (Indian or global tech).
function QuoteRows({ rows, limit, withName = false, nameMap = TECH_NAMES, emptyMessage }) {
  const clean = (Array.isArray(rows) ? rows : [])
    .filter((r) => r && r.symbol && isNum(r.changePercent))
    .slice(0, limit || undefined);
  if (clean.length === 0) return <Unavailable message={emptyMessage} />;
  return (
    <ul className="market-rows">
      {clean.map((r) => (
        <li className="market-rows__row" key={`${r.market}-${r.symbol}`}>
          <span className="market-rows__name">
            {withName ? (nameMap[r.symbol] || r.symbol) : r.symbol}
            {withName && <span className="market-rows__sym">{r.symbol}</span>}
          </span>
          <span className="market-rows__price">{fmtPrice(r.price)}</span>
          <span className={`market-rows__chg ${dirClass(r.changePercent)}`}>{fmtPct(r.changePercent)}</span>
        </li>
      ))}
    </ul>
  );
}

// A market-news list (Indian or global). Each item links to the article
// detail; nothing here claims causation — it is related, verified coverage.
function NewsList({ items }) {
  return (
    <ul className="market-news">
      {items.slice(0, 6).map((n) => (
        <li className="market-news__item" key={n.articleId}>
          <Link to={`/news/${encodeURIComponent(n.articleId)}`} className="market-news__link">
            <div className="market-news__body">
              <h3 className="market-news__title">{n.title}</h3>
              <div className="market-news__meta">
                <span>{n.source}</span>
                {n.publishedAt && (
                  <>
                    <span className="dot" />
                    <time dateTime={n.publishedAt}>{timeAgo(n.publishedAt)}</time>
                  </>
                )}
              </div>
            </div>
            <div className="market-news__side">
              {n.trust && <TrustBadge trust={n.trust} compact />}
              {Array.isArray(n.relatedSymbols) && n.relatedSymbols.length > 0 && (
                <div className="market-news__symbols">
                  {n.relatedSymbols.map((s) => (
                    <span className="market-chip" key={s}>{s}</span>
                  ))}
                </div>
              )}
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function Market() {
  const { market, isLoading, error } = useMarket();
  const [moverTab, setMoverTab] = useState("gainers");

  if (isLoading) {
    return (
      <AppLayout title="Market Intelligence" subtitle="Indian markets, movers & the news behind them">
        <div className="market-page page-enter">
          <header className="market-page__intro">
            <h1>Market Intelligence</h1>
            <p className="market-page__lede">Indian markets, technology stocks, and the news shaping them.</p>
          </header>
          {/* One placeholder per real section so the full page shape appears
              immediately — the shell never blocks on the data. */}
          {[
            "Market Today",
            "What Moved Today",
            "Indian Technology Watch",
            "Global Technology Watch",
            "What May Be Affecting Prices",
            "Indian Market News",
            "Global Technology & Market News",
          ].map((title) => (
            <div className="market-section market-section--skeleton" key={title} aria-hidden="true">
              <span /><span /><span />
            </div>
          ))}
        </div>
      </AppLayout>
    );
  }

  if (error || !market) {
    return (
      <AppLayout title="Market Intelligence" subtitle="Indian markets, movers & the news behind them">
        <div className="market-page page-enter">
          <div className="market-section market-section--center">
            <h2><Icon name="activity" /> Market data is unavailable</h2>
            <p className="market-note market-note--muted">
              We couldn't reach the market service right now. Please try again in a moment.
            </p>
            <Link to="/dashboard" className="btn btn-primary">Back to Dashboard</Link>
          </div>
        </div>
      </AppLayout>
    );
  }

  const inStatus = statusChip(market.marketStatus?.IN);
  const indices = Array.isArray(market.overview?.indices?.in?.data) ? market.overview.indices.in.data : [];
  const signals = market.signals?.data || {};
  const gainers = Array.isArray(signals.topGainers) ? signals.topGainers : [];
  const losers = Array.isArray(signals.topLosers) ? signals.topLosers : [];
  const why = Array.isArray(market.whyIsItMoving?.data) ? market.whyIsItMoving.data : [];
  const indianNews = Array.isArray(market.indianMarketNews?.data) ? market.indianMarketNews.data : [];
  const globalNews = Array.isArray(market.globalMarketNews?.data) ? market.globalMarketNews.data : [];

  // Keep "What May Be Affecting Prices" concise: the strongest few moves only,
  // by absolute percent change — not the full mover dump.
  const whyTop = [...why]
    .filter((w) => w && w.symbol && isNum(w.changePercent))
    .sort((a, b) => Math.abs(b.changePercent) - Math.abs(a.changePercent))
    .slice(0, 6);

  return (
    <AppLayout
      title="Market Intelligence"
      subtitle="Indian markets, movers & the news behind them"
      chatIntro={CHAT_INTRO}
    >
      <div className="market-page page-enter">
        <header className="market-page__intro">
          <h1>Market Intelligence</h1>
          <p className="market-page__lede">Indian markets, technology stocks, and the news shaping them.</p>
          <div className="market-page__meta">
            {inStatus.known && (
              <span className={`market-status-chip ${inStatus.cls}`}>
                <span className="market-status-chip__dot" /> {inStatus.label}
              </span>
            )}
            {market.generatedAt && (
              <span className="market-page__timestamp">
                <Icon name="clock" /> Updated {timeAgo(market.generatedAt)}
              </span>
            )}
          </div>
        </header>

        {/* Market Today — India's key indices */}
        <Section
          title="Market Today"
          helper="India's benchmark indices right now."
          section={market.overview?.indices?.in}
          emptyMessage="Index values are currently unavailable."
        >
          <div className="market-index-row">
            {indices.map((row) => (
              <IndexCard row={row} key={`${row.market}-${row.symbol}`} />
            ))}
          </div>
        </Section>

        {/* What Moved Today — top gainers / losers */}
        <Section
          title="What Moved Today"
          helper="The day's biggest moves on the Indian market."
          section={market.signals}
          emptyMessage="No standout gainers or losers to report right now."
        >
          <div className="market-tabs" role="tablist" aria-label="Movers">
            <button
              type="button"
              role="tab"
              aria-selected={moverTab === "gainers"}
              className={`market-tab ${moverTab === "gainers" ? "is-active" : ""}`}
              onClick={() => setMoverTab("gainers")}
            >
              <Icon name="trending-up" /> Top Gainers
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={moverTab === "losers"}
              className={`market-tab ${moverTab === "losers" ? "is-active" : ""}`}
              onClick={() => setMoverTab("losers")}
            >
              <Icon name="trending-down" /> Top Losers
            </button>
          </div>
          {moverTab === "gainers" ? (
            <QuoteRows rows={gainers} limit={6} emptyMessage="No gainers to show right now." />
          ) : (
            <QuoteRows rows={losers} limit={6} emptyMessage="No losers to show right now." />
          )}
        </Section>

        {/* Indian Technology Watch */}
        <Section
          title="Indian Technology Watch"
          helper="How major Indian technology stocks are moving today."
          section={market.techWatch?.in}
          emptyMessage="Technology stock quotes are currently unavailable."
        >
          <QuoteRows
            rows={market.techWatch?.in?.data}
            withName
            emptyMessage="No technology quotes with usable values right now."
          />
        </Section>

        {/* Global Technology Watch — supporting context, not a US dashboard */}
        <Section
          title="Global Technology Watch"
          helper="How major global technology companies are moving today."
          section={market.techWatch?.us}
          emptyMessage="Global technology quotes are currently unavailable."
        >
          <QuoteRows
            rows={market.techWatch?.us?.data}
            withName
            nameMap={GLOBAL_TECH_NAMES}
            limit={6}
            emptyMessage="No global technology quotes with usable values right now."
          />
        </Section>

        {/* What May Be Affecting Prices — related coverage, never a cause claim */}
        <Section
          title="What May Be Affecting Prices"
          helper="Recent coverage that lines up with today's biggest moves — related, not confirmed as the cause."
          section={market.whyIsItMoving}
          emptyMessage="No notable moves line up with recent coverage right now."
        >
          <ul className="market-why">
            {whyTop.map((w, i) => {
              const hasCoverage = Array.isArray(w.relatedArticleIds) && w.relatedArticleIds.length > 0;
              return (
                <li className="market-why__item" key={`${w.symbol}-${i}`}>
                  <div className="market-why__head">
                    <span className="market-why__sym">{TECH_NAMES[w.symbol] || w.symbol}</span>
                    <span className={`market-why__chg ${dirClass(w.changePercent)}`}>{fmtPct(w.changePercent)}</span>
                  </div>
                  <p className="market-why__note">
                    {hasCoverage ? "Related coverage found." : "No directly linked coverage."}
                  </p>
                </li>
              );
            })}
          </ul>
        </Section>

        {/* Indian Market News — only stories with a defensible Indian market link */}
        <Section
          title="Indian Market News"
          helper="Verified Indian market and company stories connected to today's activity."
          section={market.indianMarketNews}
          emptyMessage="No Indian market news linked to today's activity."
        >
          <NewsList items={indianNews} />
        </Section>

        {/* Global Technology & Market News — tracked global companies, real events */}
        <Section
          title="Global Technology & Market News"
          helper="Verified stories on major global technology companies with a clear market link."
          section={market.globalMarketNews}
          emptyMessage="No global technology market news right now."
        >
          <NewsList items={globalNews} />
        </Section>

      </div>
    </AppLayout>
  );
}

