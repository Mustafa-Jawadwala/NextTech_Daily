import { useEffect, useRef } from "react";
import Icon from "./Icon";
import { useStockTicker } from "../hooks/useStockTicker";

function StockItem({ stock }) {
  const isPositive = stock.change >= 0;
  const pct = Math.abs(stock.changePercent ?? (stock.change / stock.price) * 100).toFixed(2);
  const priceRef = useRef(null);
  const prevFlash = useRef(null);

  useEffect(() => {
    if (stock.flash && stock.flash !== prevFlash.current && priceRef.current) {
      const el = priceRef.current;
      el.classList.remove("flash-up", "flash-down");
      void el.offsetWidth; // restart animation
      el.classList.add(stock.flash === "up" ? "flash-up" : "flash-down");
    }
    prevFlash.current = stock.flash;
  }, [stock.flash, stock.price]);

  return (
    <span className="stock-item" data-symbol={stock.symbol}>
      <span className="stock-item__symbol">{stock.symbol}</span>
      <span className="stock-item__name">{stock.name}</span>
      <span className="stock-item__price" ref={priceRef}>${stock.price.toFixed(2)}</span>
      <span className={`stock-item__change ${isPositive ? "is-positive" : "is-negative"}`}>
        <Icon name={isPositive ? "trending-up" : "trending-down"} />
        {isPositive ? "+" : "-"}{pct}%
      </span>
      <span
        className="stock-item__stale"
        hidden={!stock.stale}
        title="Live price unavailable — showing last known value"
      >
        <Icon name="wifi-off" />
      </span>
    </span>
  );
}

export default function StockTicker() {
  const { stocks, isLive } = useStockTicker();
  const items = [...stocks, ...stocks]; // duplicate for seamless loop

  return (
    <div className="ticker">
      <span className="ticker__label">
        {isLive ? (
          <>
            <span className="ticker__dot" /> Market Pulse
          </>
        ) : (
          <>
            <span className="ticker__dot" style={{ background: "var(--text-muted)", boxShadow: "none" }} /> Market
            Pulse — reconnecting
          </>
        )}
      </span>
      <div className="ticker__track">
        {items.map((stock, i) => (
          <StockItem stock={stock} key={`${stock.symbol}-${i}`} />
        ))}
      </div>
    </div>
  );
}
