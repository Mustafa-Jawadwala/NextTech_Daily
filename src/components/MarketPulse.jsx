import { Link } from "react-router-dom";
import Icon from "./Icon";
import { useMarket } from "../hooks/useMarket";

/**
 * Market Pulse — a compact, glanceable rail card backed by the existing
 * GET /api/market endpoint (via useMarket). It SUPERSEDES the old client-side
 * Finnhub StockTicker: one server-side, cached, fact-checked source instead
 * of a browser-exposed API key and a scrolling marquee.
 *
 * This is deliberately NOT a trading terminal. It shows: IN/US market
 * open-closed status, a few of the day's biggest tech movers, the backend's
 * deterministic AI-watch brief line, and up to three related verified
 * NextTechDaily stories that link back into /news/:id.
 *
 * It honours the per-section envelope from the API:
 *  - loading  -> skeleton
 *  - a section that fell back to its last-known-good value (mode:
 *    "stale_cache") -> a small "showing previous data" note, never presented
 *    as current
 *  - nothing usable / request failed -> a neutral "unavailable" message,
 *    NEVER zeros (a missing price must not read as "unchanged").
 */

const MOVER_LIMIT = 4;
const NEWS_LIMIT = 3;

function statusLabel(value) {
  const v = String(value || "").toLowerCase();
  if (v.includes("open")) return "Open";
  if (v.includes("close")) return "Closed";
  return "—";
}

// Merge the US + IN tech-watch sections, keep only rows with real numbers
// (the API already nulls out missing prices/percents rather than zeroing
// them), and surface the biggest absolute movers.
function collectMovers(market) {
  const rows = [];
  for (const section of [market?.techWatch?.us, market?.techWatch?.in]) {
    if (Array.isArray(section?.data)) rows.push(...section.data);
  }
  return rows
    .filter((m) => m && m.symbol && typeof m.price === "number" && typeof m.changePercent === "number")
    .sort((a, b) => Math.abs(b.changePercent) - Math.abs(a.changePercent))
    .slice(0, MOVER_LIMIT);
}

// True when any section we actually display fell back to stale cache.
function isStale(market) {
  const sections = [market?.techWatch?.us, market?.techWatch?.in, market?.aiWatch, market?.marketMovingNews];
  return sections.some((s) => s && s.status === "not_updated" && s.mode === "stale_cache");
}

export default function MarketPulse() {
  const { market, isLoading, error } = useMarket();

  if (isLoading) {
    return (
      <div className="rail-card market-pulse">
        <h3><Icon name="activity" /> Market Pulse</h3>
        <div className="market-pulse__skeleton" aria-hidden="true">
          <span /><span /><span />
        </div>
      </div>
    );
  }

  const movers = market ? collectMovers(market) : [];
  const brief = market?.aiWatch?.data?.brief || null;
  const news = Array.isArray(market?.marketMovingNews?.data)
    ? market.marketMovingNews.data.slice(0, NEWS_LIMIT)
    : [];
  const hasContent = movers.length > 0 || news.length > 0 || Boolean(brief);

  if (error || !market || !hasContent) {
    return (
      <div className="rail-card market-pulse">
        <h3><Icon name="activity" /> Market Pulse</h3>
        <p className="market-pulse__empty">Market data is unavailable right now.</p>
      </div>
    );
  }

  const statusIn = statusLabel(market.marketStatus?.IN);
  const statusUs = statusLabel(market.marketStatus?.US);

  return (
    <div className="rail-card market-pulse">
      <h3><Icon name="activity" /> Market Pulse</h3>

      <div className="market-pulse__status">
        <span>IN <b>{statusIn}</b></span>
        <span>US <b>{statusUs}</b></span>
      </div>

      {movers.length > 0 && (
        <ul className="market-pulse__movers">
          {movers.map((m) => {
            const up = m.changePercent >= 0;
            return (
              <li key={`${m.market}-${m.symbol}`}>
                <span className="market-pulse__sym">{m.symbol}</span>
                <span className="market-pulse__price">{m.price.toFixed(2)}</span>
                <span className={`market-pulse__chg ${up ? "is-up" : "is-down"}`}>
                  <Icon name={up ? "trending-up" : "trending-down"} />
                  {up ? "+" : ""}{m.changePercent.toFixed(2)}%
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {brief && <p className="market-pulse__brief">{brief}</p>}

      {news.length > 0 && (
        <div className="market-pulse__news">
          <span className="market-pulse__news-label">Related coverage</span>
          {news.map((n) => (
            <Link
              key={n.articleId}
              to={`/news/${encodeURIComponent(n.articleId)}`}
              className="market-pulse__news-item"
            >
              <b>{n.title}</b>
              <span>{n.source}</span>
            </Link>
          ))}
        </div>
      )}

      {isStale(market) && (
        <p className="market-pulse__note">Showing previous data — the latest update is unavailable.</p>
      )}
    </div>
  );
}
