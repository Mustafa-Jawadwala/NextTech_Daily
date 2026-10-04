import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import NewsCard from "../components/NewsCard";
import Icon from "../components/Icon";
import { NewsData } from "../data/newsData";

const STEPS = [
  {
    title: "We pull the raw feed",
    desc: "NextTech Daily ingests breaking coverage from a broad range of global and Indian sources, around the clock.",
  },
  {
    title: "AI reads and distills it",
    desc: "Every article is summarized, rewritten in plain language, and scored for tone — before you ever open it.",
  },
  {
    title: "You get the clear version",
    desc: "Skim the summary, ask a follow-up question, or browse a clean daily digest of what matters.",
  },
];

const PREVIEW_IDS = ["a1", "a3"]; // one straightforward positive story, one more nuanced one

/** Reveals sections as they scroll into view. */
function useScrollReveal() {
  const rootRef = useRef(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || !("IntersectionObserver" in window)) return;

    const targets = root.querySelectorAll(".step, .news-card");
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("anim-fade-in-up");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.15 }
    );

    targets.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  return rootRef;
}

export default function Landing() {
  const previewArticles = PREVIEW_IDS.map((id) => NewsData.byId(id)).filter(Boolean);
  const rootRef = useScrollReveal();

  return (
    <div ref={rootRef}>
      <Navbar />

      <main>
        {/* ===================== HERO ===================== */}
        <section className="hero">
          <div className="container hero__inner">
            <div className="hero__content anim-fade-in-up">
              <span className="eyebrow">AI News Desk</span>
              <h1>
                News, <span className="text-gradient">distilled.</span>
              </h1>
              <p className="text-lede">
                NextTech Daily reads the day's coverage so you don't have to —
                then summarizes, simplifies, and scores the tone of every
                story that matters to you.
              </p>

              <div className="hero__actions">
                <Link to="/signup" className="btn btn-primary btn-lg">
                  Create free account <Icon name="arrow-right" />
                </Link>
                <Link to="/dashboard" className="btn btn-ghost btn-lg">
                  Explore the news
                </Link>
              </div>

              <p className="hero__proof">
                Free to start · Summaries, sentiment &amp; plain-language explanations on every story
              </p>
            </div>

            <div className="hero-signature anim-fade-in-up" style={{ "--stagger-index": 2 }}>
              <div className="source-chip source-chip--1">
                <span className="source-chip__tag">REUTERS</span>
                <p>Global chip alliance announces $40 billion joint fund for next-gen fabrication plants.</p>
              </div>
              <div className="source-chip source-chip--2">
                <span className="source-chip__tag">BLOOMBERG</span>
                <p>Officials say new fabs could cut advanced chip production timelines by eighteen months.</p>
              </div>

              <span className="hero-signature__badge">
                <Icon name="arrow-down" />
              </span>

              <div className="summary-card">
                <span className="ai-label">
                  <Icon name="sparkles" /> AI Summary
                </span>
                <p>
                  Chipmakers and governments are pooling $40B to build new
                  factories across multiple regions — so the world isn't
                  dependent on one place for critical chips.
                </p>
                <div className="summary-card__footer">
                  <span className="badge-sentiment" data-sentiment="positive">
                    <Icon name="trending-up" /> Positive
                  </span>
                  <span className="summary-card__time">
                    <Icon name="sparkles" /> AI summary
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ===================== TRUST STRIP ===================== */}
        <section className="trust-strip">
          <div className="container">
            <p>
              Summarizing live coverage from leading global and Indian newsrooms
            </p>
          </div>
        </section>

        {/* ===================== HOW IT WORKS ===================== */}
        <section className="section" id="how-it-works">
          <div className="container">
            <div className="section-head align-center">
              <span className="eyebrow">How it works</span>
              <h2>From raw wire to clear insight</h2>
              <p className="text-lede">Three steps happen automatically, every time a story breaks.</p>
            </div>

            <div className="steps">
              {STEPS.map((step) => (
                <div className="step" key={step.title}>
                  <h3>{step.title}</h3>
                  <p>{step.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ===================== LIVE PREVIEW ===================== */}
        <section className="section live-preview" id="preview" style={{ background: "var(--bg-elevated)" }}>
          <div className="container">
            <div className="section-head align-center">
              <span className="eyebrow">See it for yourself</span>
              <h2>This is how each story looks</h2>
              <p className="text-lede">A sample card — summary, sentiment and plain-language explanation, the way you'll see it in the app.</p>
            </div>

            <div className="live-preview__grid">
              {previewArticles.map((article) => (
                <NewsCard article={article} key={article.id} />
              ))}
            </div>
          </div>
        </section>

        {/* ===================== FINAL CTA ===================== */}
        <section className="section">
          <div className="container">
            <div className="final-cta">
              <span className="eyebrow">Start free</span>
              <h2>
                Stop skimming.<br />Start understanding.
              </h2>
              <p>Create your free account and start reading the clear version of the news today.</p>
              <div className="final-cta__actions">
                <Link to="/signup" className="btn btn-primary btn-lg">Create free account</Link>
                <Link to="/login" className="btn btn-ghost btn-lg">I already have an account</Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
