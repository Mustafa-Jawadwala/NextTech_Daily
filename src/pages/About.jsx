import { useEffect } from "react";
import { Link } from "react-router-dom";
import AppLayout from "../components/AppLayout";
import Icon from "../components/Icon";

/**
 * About — editorial, compact explanation of NextTechDaily.
 * Flow: Hero → What it is → What happens to a story →
 * Confidence spectrum → Signals → Limitations → Start Reading.
 * All colors/spacing via existing CSS variables; dark-mode safe.
 */

const PROCESS_STEPS = [
  {
    key: "collect",
    title: "Collect",
    desc: "Stories are gathered from configured news sources as they publish.",
    icon: "rss",
  },
  {
    key: "clean",
    title: "Clean",
    desc: "Duplicate and repetitive coverage of the same event is filtered out.",
    icon: "repeat",
  },
  {
    key: "understand",
    title: "Understand",
    desc: "AI helps summarize the story and explain it in plain language.",
    icon: "sparkles",
  },
  {
    key: "check",
    title: "Check",
    desc: "Available supporting evidence and fact-check information are considered.",
    icon: "shield-check",
  },
  {
    key: "read",
    title: "Read",
    desc: "The result is presented in a cleaner, easier-to-follow format.",
    icon: "layout",
  },
];

const CONFIDENCE_BANDS = [
  { range: "0–39", label: "Low confidence", desc: "Limited supporting evidence." },
  { range: "40–59", label: "Uncertain", desc: "Not enough supporting evidence yet." },
  { range: "60–74", label: "Reasonably supported", desc: "Available signals provide meaningful support." },
  { range: "75–89", label: "Strongly supported", desc: "Multiple supporting signals indicate stronger confidence." },
  { range: "90–100", label: "Very strongly supported", desc: "Signals provide unusually strong support." },
];

const SIGNALS = [
  {
    title: "Source",
    desc: "Where the story comes from and how it was reported.",
    icon: "file-text",
  },
  {
    title: "Corroboration",
    desc: "Whether independent reporting supports the same account.",
    icon: "git-branch",
  },
  {
    title: "Fact-check",
    desc: "Whether relevant fact-check information exists for the claims.",
    icon: "check-circle-2",
  },
  {
    title: "AI analysis",
    desc: "AI-assisted analysis of the available article information.",
    icon: "brain",
  },
];

const LIMITATIONS = [
  {
    title: "AI can make mistakes",
    desc: "Summaries and analysis can occasionally be wrong or oversimplified.",
  },
  {
    title: "Breaking stories can change",
    desc: "Early reports are often incomplete and updated as facts emerge.",
  },
  {
    title: "Evidence can be incomplete",
    desc: "Some claims lack enough independent evidence to judge confidently.",
  },
];

export default function About() {
  // Subtle reveal-on-scroll. Respects prefers-reduced-motion and is
  // progressive — content is fully visible without JS.
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;
    const els = document.querySelectorAll(".ax-reveal");
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add("is-revealed");
            io.unobserve(e.target);
          }
        });
      },
      { threshold: 0.15 }
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  return (
    <AppLayout title="About" subtitle="How NextTechDaily works" hideChatWidget>
    <div className="about-page">
      <main>
        {/* ===== HERO — editorial opening: orientation, not conversion ===== */}
        <section className="ax-hero ax-reveal">
          <div className="container">
            <div className="ax-hero__grid">

              {/* Text column */}
              <div className="ax-hero__content">
                <span className="ax-eyebrow">About NextTechDaily</span>
                <h1 className="ax-hero__title">
                  News, <em>processed</em>
                  <br />
                  before it reaches you.
                </h1>
                <p className="ax-hero__lede">
                  NextTechDaily gathers news from multiple sources, reduces
                  duplicate coverage of the same event, and summarizes each
                  story in plain language — with supporting signals that show
                  how well each story is supported.
                </p>
                <a className="ax-hero__more" href="#how-it-works">
                  See how it works
                  <Icon name="arrow-down" />
                </a>
                <p className="ax-hero__meta">
                  On this page: how a story is processed, how confidence works,
                  and where we can be wrong.
                </p>
              </div>

              {/* Visual — the same event, three outlets, one clearer story */}
              <figure className="ax-flow">
                <div className="ax-flow__sources">
                  <div className="ax-flow__label">
                    <span>Sources</span>
                    <span>same event · 3 outlets</span>
                  </div>
                  <div className="ax-flow__stack">
                    <article className="ax-frag ax-frag--back-l" aria-hidden="true">
                      <span className="ax-frag__src">Outlet B</span>
                      <span className="ax-frag__line" />
                      <span className="ax-frag__line ax-frag__line--short" />
                    </article>
                    <article className="ax-frag ax-frag--back-r" aria-hidden="true">
                      <span className="ax-frag__src">Outlet C</span>
                      <span className="ax-frag__line" />
                      <span className="ax-frag__line ax-frag__line--short" />
                    </article>
                    <article className="ax-frag ax-frag--front">
                      <span className="ax-frag__src">Outlet A</span>
                      <p className="ax-frag__headline">
                        Investors pour billions into AI chips
                      </p>
                    </article>
                  </div>
                </div>

                <span className="ax-flow__link" aria-hidden="true" />

                <div className="ax-flow__process">
                  <span className="ax-flow__step">
                    <Icon name="rss" /> Collect
                  </span>
                  <span className="ax-flow__chev" aria-hidden="true" />
                  <span className="ax-flow__step">
                    <Icon name="repeat" /> Clean
                  </span>
                  <span className="ax-flow__chev" aria-hidden="true" />
                  <span className="ax-flow__step">
                    <Icon name="shield-check" /> Check
                  </span>
                </div>

                <span className="ax-flow__link" aria-hidden="true" />

                <article className="ax-flow__story">
                  <div className="ax-flow__story-head">
                    <span className="ax-flow__chip">One clearer story</span>
                    <span className="ax-flow__time">2h ago</span>
                  </div>
                  <h2 className="ax-flow__headline">
                    Major funding shifts toward AI hardware
                  </h2>
                  <div className="ax-flow__summary">
                    <span className="ax-ai-label">
                      <Icon name="sparkles" /> AI summary
                    </span>
                    <p>
                      Global investment is moving toward AI-specific
                      infrastructure, reducing reliance on single-region supply
                      chains.
                    </p>
                  </div>
                  <div className="ax-flow__signal">
                    <span className="ax-signal-bar" aria-hidden="true">
                      <span style={{ width: "78%" }} />
                    </span>
                    <span className="ax-signal-text">Strongly supported</span>
                  </div>
                </article>

                <figcaption className="ax-flow__caption">
                  Three reports of one event, distilled into one story.
                </figcaption>
              </figure>
            </div>

            {/* At a glance */}
            <div className="ax-glance">
              <div className="ax-glance__item">
                <span className="ax-glance__icon">
                  <Icon name="rss" />
                </span>
                <div>
                  <span className="ax-glance__term">Collect</span>
                  <span className="ax-glance__desc">
                    Stories from configured sources
                  </span>
                </div>
              </div>
              <div className="ax-glance__item">
                <span className="ax-glance__icon">
                  <Icon name="repeat" />
                </span>
                <div>
                  <span className="ax-glance__term">Clean</span>
                  <span className="ax-glance__desc">
                    Duplicate and repetitive coverage reduced
                  </span>
                </div>
              </div>
              <div className="ax-glance__item">
                <span className="ax-glance__icon">
                  <Icon name="shield-check" />
                </span>
                <div>
                  <span className="ax-glance__term">Check</span>
                  <span className="ax-glance__desc">
                    Supporting signals surfaced
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ===== WHAT IS NEXTTECHDAILY ===== */}
        <section className="ax-section ax-reveal">
          <div className="container">
            <div className="ax-split">
              <div className="ax-split__text">
                <span className="ax-eyebrow">What is NextTechDaily?</span>
                <h2>A news platform built for understanding, not scrolling.</h2>
                <p>
                  NextTechDaily is a news platform built to make fast-moving
                  stories easier to understand. Instead of showing you every
                  outlet's version of the same event, it gives you one clear
                  version — with the context and evidence signals you need to
                  judge it for yourself.
                </p>
                <ul className="ax-ticks">
                  <li>
                    <Icon name="check" /> Less repetition — each story, once
                  </li>
                  <li>
                    <Icon name="check" /> Plain-language summaries of complex news
                  </li>
                  <li>
                    <Icon name="check" /> Context on why a story matters
                  </li>
                  <li>
                    <Icon name="check" /> Verification signals on how well it's supported
                  </li>
                </ul>
              </div>
              <div className="ax-split__visual" aria-hidden="true">
                <div className="ax-raw-stack">
                  <span className="ax-raw-chip">Same story · Outlet A</span>
                  <span className="ax-raw-chip">Same story · Outlet B</span>
                  <span className="ax-raw-chip">Same story · Outlet C</span>
                </div>
                <div className="ax-arrow">
                  <Icon name="arrow-down" />
                </div>
                <div className="ax-clean-card">
                  <span className="ax-ai-label">
                    <Icon name="sparkles" /> One clean story
                  </span>
                  <p>The event, summarized — with supporting signals attached.</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ===== WHAT HAPPENS TO A STORY ===== */}
        <section id="how-it-works" className="ax-section ax-reveal">
          <div className="container">
            <div className="ax-section__header">
              <span className="ax-eyebrow">The pipeline</span>
              <h2>What happens to a story before you read it</h2>
              <p>Five simple stages stand between a raw headline and your feed.</p>
            </div>
            <ol className="ax-process">
              {PROCESS_STEPS.map((step, i) => (
                <li key={step.key} className="ax-process__step">
                  <div className="ax-process__marker">
                    <span className="ax-process__icon">
                      <Icon name={step.icon} />
                    </span>
                    {i < PROCESS_STEPS.length - 1 && (
                      <span className="ax-process__connector" aria-hidden="true" />
                    )}
                  </div>
                  <h3>{step.title}</h3>
                  <p>{step.desc}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* ===== CONFIDENCE ===== */}
        <section className="ax-section ax-reveal">
          <div className="container">
            <div className="ax-section__header">
              <span className="ax-eyebrow">Verification</span>
              <h2>How confident should you be?</h2>
              <p>
                Verification is a signal, not a guarantee. NextTechDaily does
                not claim to know absolute truth — it shows you how strong the
                available supporting signals are at the time a story is
                processed. AI can make mistakes, breaking news can change, and
                some claims simply do not have enough evidence yet.
              </p>
            </div>
            <div className="ax-spectrum">
              {CONFIDENCE_BANDS.map((band) => (
                <div key={band.range} className="ax-band">
                  <span className="ax-band__range">{band.range}</span>
                  <span className="ax-band__label">{band.label}</span>
                  <span className="ax-band__desc">{band.desc}</span>
                </div>
              ))}
            </div>
            <p className="ax-note">
              A score reflects the strength of supporting evidence — not a
              probability that a story is true.
            </p>
          </div>
        </section>

        {/* ===== SIGNALS ===== */}
        <section className="ax-section ax-reveal">
          <div className="container">
            <div className="ax-section__header">
              <span className="ax-eyebrow">Signals</span>
              <h2>What goes into that signal</h2>
            </div>
            <ul className="ax-signals">
              {SIGNALS.map((s) => (
                <li key={s.title} className="ax-signal">
                  <span className="ax-signal__icon">
                    <Icon name={s.icon} />
                  </span>
                  <div>
                    <h3>{s.title}</h3>
                    <p>{s.desc}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ===== LIMITATIONS ===== */}
        <section className="ax-section ax-reveal">
          <div className="container">
            <div className="ax-honest">
              <div className="ax-honest__intro">
                <span className="ax-eyebrow">Transparency</span>
                <h2>Where we can be wrong</h2>
                <p>
                  Use these signals as guidance. When something really matters,
                  check the original sources too.
                </p>
              </div>
              <ul className="ax-honest__list">
                {LIMITATIONS.map((l) => (
                  <li key={l.title}>
                    <h3>{l.title}</h3>
                    <p>{l.desc}</p>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* ===== FINAL CTA ===== */}
        {/* ===== DATA & API CONTRIBUTION — GNews acknowledgement (above the CTA) ===== */}
        <section className="ax-credits ax-reveal" aria-labelledby="ax-credits-title">
          <div className="container">
            <div className="ax-credits__panel">
              <div className="ax-credits__body">
                <span className="ax-credits__eyebrow">Data &amp; API contribution</span>
                <h2 id="ax-credits-title" className="ax-credits__title">Powered by GNews</h2>
                <p className="ax-credits__text">
                  We sincerely appreciate GNews for providing the news data and API
                  infrastructure that helps power NextTechDaily&apos;s news discovery
                  experience. GNews plays an important role in bringing timely news
                  articles and metadata into the platform, supporting our AI-assisted
                  news discovery, summarization, verification, and contextual experience.
                </p>
              </div>
              <a
                className="ax-credits__link"
                href="https://gnews.io/"
                target="_blank"
                rel="noopener noreferrer"
              >
                Visit GNews <span aria-hidden="true">&rarr;</span>
              </a>
            </div>
          </div>
        </section>

        <section className="ax-final ax-reveal">
          <div className="container">
            <div className="ax-final__box">
              <h2>Start with the news that matters.</h2>
              <p>
                Explore the latest stories, summaries and context on
                NextTechDaily.
              </p>
              <Link to="/dashboard" className="btn btn-primary btn-lg">
                Start Reading
              </Link>
            </div>
          </div>
        </section>
      </main>
    </div>
    </AppLayout>
  );
}