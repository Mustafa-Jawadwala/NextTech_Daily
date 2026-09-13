import { useEffect, useRef, useState } from "react";
import { STOCKS_SEED } from "../data/mockStocks";

const FINNHUB_QUOTE_URL = "https://finnhub.io/api/v1/quote";
const REFRESH_INTERVAL_MS = 30000;

const API_KEY = import.meta.env.VITE_FINNHUB_API_KEY || "";
const hasApiKey = Boolean(API_KEY);

/** Fetch one symbol's live quote from Finnhub. Returns null on failure. */
async function fetchQuote(symbol) {
  const url = `${FINNHUB_QUOTE_URL}?symbol=${symbol}&token=${API_KEY}`;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    // Finnhub returns c=current price, d=change, dp=percent change
    if (typeof data.c !== "number" || data.c === 0) throw new Error("Empty quote");
    return { price: data.c, change: data.d, changePercent: data.dp };
  } catch (err) {
    console.warn(`[NextTech Daily] Live quote failed for ${symbol}:`, err.message);
    return null;
  }
}

/**
 * Manages the stock ticker's live state. Falls back gracefully per-symbol:
 * a failed fetch keeps the stock's last known price and marks it stale
 * rather than breaking the row. Without an API key, seed prices are shown
 * as-is and isLive stays false.
 */
export function useStockTicker() {
  const [stocks, setStocks] = useState(() => STOCKS_SEED.map((s) => ({ ...s, stale: false, flash: null })));
  const intervalRef = useRef(null);
  // Keep a ref of the latest stocks so the interval closure always reads current prices.
  const stocksRef = useRef(stocks);
  stocksRef.current = stocks;

  useEffect(() => {
    if (!hasApiKey) return;

    let cancelled = false;

    const refreshAll = async () => {
      const results = await Promise.all(
        stocksRef.current.map(async (stock) => ({ stock, quote: await fetchQuote(stock.symbol) }))
      );
      if (cancelled) return;

      setStocks((prev) =>
        prev.map((stock) => {
          const result = results.find((r) => r.stock.symbol === stock.symbol);
          if (!result?.quote) return { ...stock, stale: true, flash: null };
          const { quote } = result;
          const flash = quote.price > stock.price ? "up" : quote.price < stock.price ? "down" : null;
          return { ...stock, price: quote.price, change: quote.change, changePercent: quote.changePercent, stale: false, flash };
        })
      );
    };

    refreshAll();
    intervalRef.current = setInterval(refreshAll, REFRESH_INTERVAL_MS);

    return () => {
      cancelled = true;
      clearInterval(intervalRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { stocks, isLive: hasApiKey };
}
