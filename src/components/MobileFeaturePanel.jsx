import { useState } from "react";
import Icon from "./Icon";
import { DigestTeaserCard, TrendingTopicsCard, AskAiTeaserCard } from "./HomeRailCards";

const TABS = [
  { id: "digest", label: "Digest", icon: "mail" },
  { id: "trending", label: "Trending", icon: "flame" },
  { id: "ask-ai", label: "Ask AI", icon: "bot" },
];

/**
 * Mobile/tablet-only compact access to the homepage's Digest, Trending
 * Topics, and Ask AI sections — a small set of edge tabs (loosely
 * inspired by Android Studio's vertical tool-window tabs) that expand
 * into a slide-in drawer, instead of requiring a scroll past the whole
 * news feed to reach the sidebar content (which, on this width range,
 * moves below the feed — see dashboard.css's 1300px breakpoint).
 *
 * Renders the *same* card components as the desktop sidebar
 * (see HomeRailCards.jsx) — no separate data fetching or duplicated
 * markup, just a different container for the same content. `trending`
 * is passed down from Dashboard, which already computes it from
 * useNewsFeed(); Digest and Ask AI are just links to their existing
 * pages, same as the desktop cards.
 *
 * Hidden entirely on desktop via CSS (mobile-feature-panel.css) —
 * matches the same 1300px breakpoint where the sidebar relocates.
 */
export default function MobileFeaturePanel({ trending }) {
  const [activeTab, setActiveTab] = useState(null);

  const toggleTab = (id) => setActiveTab((current) => (current === id ? null : id));
  const close = () => setActiveTab(null);

  const activeMeta = TABS.find((t) => t.id === activeTab);

  return (
    <div className="mobile-feature-panel">
      <div className="mobile-feature-panel__tabs" role="tablist" aria-label="Quick access">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={`mobile-feature-panel__tab ${activeTab === tab.id ? "is-active" : ""}`}
            onClick={() => toggleTab(tab.id)}
            role="tab"
            aria-selected={activeTab === tab.id}
          >
            <Icon name={tab.icon} />
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      <button
        type="button"
        className={`mobile-feature-panel__backdrop ${activeTab ? "is-open" : ""}`}
        aria-label="Close panel"
        onClick={close}
        tabIndex={activeTab ? 0 : -1}
      />

      <div
        className={`mobile-feature-panel__drawer ${activeTab ? "is-open" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={activeMeta?.label || "Quick access panel"}
        aria-hidden={!activeTab}
      >
        <div className="mobile-feature-panel__drawer-head">
          <b>{activeMeta?.label}</b>
          <button type="button" className="mobile-feature-panel__close" aria-label="Close" onClick={close}>
            <Icon name="x" />
          </button>
        </div>
        <div className="mobile-feature-panel__drawer-body">
          {activeTab === "digest" && <DigestTeaserCard />}
          {activeTab === "trending" && <TrendingTopicsCard trending={trending} />}
          {activeTab === "ask-ai" && <AskAiTeaserCard />}
        </div>
      </div>
    </div>
  );
}
