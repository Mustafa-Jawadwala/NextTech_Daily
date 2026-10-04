// Pure display helpers for Market quotes (no React, no I/O — unit-testable).
// A missing number is NEVER coerced to 0: it renders as "—".
// Prices stay in the market's NATIVE currency; nothing here converts.

const CURRENCY_SYMBOL = { IN: "₹", US: "$" };

export const isNum = (v) => typeof v === "number" && Number.isFinite(v);

/** Currency symbol for a quote's market ("IN" -> ₹, "US" -> $). Unknown
 * markets get no symbol rather than a guessed one. */
export const currencySymbol = (market) => CURRENCY_SYMBOL[market] || "";

export const fmtNumber = (v) =>
  isNum(v) ? v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "—";

/** Price with the market's currency symbol, e.g. "₹4,120.50" / "$187.30". */
export const fmtMoney = (v, market) => (isNum(v) ? `${currencySymbol(market)}${fmtNumber(v)}` : "—");

/** Compact secondary line for a quote row: open · day range · previous close.
 * Only fields the provider actually supplied are shown; returns "" when none. */
export function quoteDetailLine(q) {
  const parts = [];
  if (isNum(q.open)) parts.push(`Open ${fmtMoney(q.open, q.market)}`);
  if (isNum(q.dayLow) && isNum(q.dayHigh)) {
    parts.push(`Day ${fmtMoney(q.dayLow, q.market)} – ${fmtMoney(q.dayHigh, q.market)}`);
  } else if (isNum(q.dayHigh)) parts.push(`High ${fmtMoney(q.dayHigh, q.market)}`);
  else if (isNum(q.dayLow)) parts.push(`Low ${fmtMoney(q.dayLow, q.market)}`);
  if (isNum(q.previousClose)) parts.push(`Prev ${fmtMoney(q.previousClose, q.market)}`);
  return parts.join(" · ");
}