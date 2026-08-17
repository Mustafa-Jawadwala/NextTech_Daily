/**
 * NewsMind AI — Stock Data (fallback / placeholder values)
 * These prices render immediately on load and are overwritten with real
 * quotes once a Finnhub API key is configured (see .env.example). Without
 * a key, these placeholder values are shown as-is.
 */
export const STOCKS_SEED = [
  { symbol: "AAPL", name: "Apple", price: 231.42, change: 2.14 },
  { symbol: "MSFT", name: "Microsoft", price: 468.9, change: 1.02 },
  { symbol: "GOOGL", name: "Alphabet", price: 192.35, change: -0.86 },
  { symbol: "AMZN", name: "Amazon", price: 224.77, change: 0.64 },
  { symbol: "NVDA", name: "NVIDIA", price: 148.21, change: 3.45 },
  { symbol: "META", name: "Meta", price: 612.58, change: -1.32 },
  { symbol: "TSLA", name: "Tesla", price: 267.09, change: -2.78 },
  { symbol: "NFLX", name: "Netflix", price: 891.4, change: 0.91 },
  { symbol: "AMD", name: "AMD", price: 172.63, change: 4.02 },
  { symbol: "INTC", name: "Intel", price: 31.85, change: -0.45 },
];
