import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import AppLayout from "../components/AppLayout";
import NewsCard from "../components/NewsCard";
import Icon from "../components/Icon";
import TrustBadge from "../components/TrustBadge";
import { NewsData, SENTIMENT_ICON } from "../data/newsData";
import { timeAgo, shareArticle } from "../lib/utils";
import { useBookmarks } from "../context/BookmarksContext";
import { useAuth } from "../context/AuthContext";
import { useAccountPrompt } from "../context/AccountPromptContext";
import { useToast } from "../context/ToastContext";
import { useNewsFeed } from "../hooks/useNewsFeed";
import { useArticle } from "../hooks/useArticle";
import { useRelatedCandidates } from "../hooks/useRelatedCandidates";
import { mergeById } from "../lib/relatedStories";
import { buildOriginalArticle } from "../lib/articleBody";

const ASK_AI_CHIPS = ["Why does this matter?", "What happens next?", "Who is affected by this?"];

// The three grounded briefing blocks that follow "The gist". Each reads a
// single enrichment field produced by the existing AI pipeline (see
// server/services/enrichArticle.js). When a field is null — the model had
// nothing honest to say, or the article predates enrichment — the block
// renders an explicit unavailable state instead of fabricated filler.
const BRIEFING_BLOCKS = [
  { key: "why", label: "Why it matters", field: "whyItMatters" },
  { key: "connected", label: "What's connected", field: "whatsConnected" },
  { key: "impact", label: "Market & technology impact", field: "marketImpact" },
];

export default function NewsDetails() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const { article, isLoading, notFound, error } = useArticle(id);
  const { articles } = useNewsFeed();
  // Same-category pool from the existing paged API (see hook) — the 50-item
  // feed alone often lacks same-topic peers for older / thin-category stories.
  const categoryPool = useRelatedCandidates(article?.category);
  const { has, toggle } = useBookmarks();
  const { user } = useAuth();
  const { openAccountPrompt } = useAccountPrompt();
  const { showToast } = useToast();

  const initialMode = searchParams.get("mode") === "simple" ? "simple" : "summary";
  const [aiMode, setAiMode] = useState(initialMode);
  const [thread, setThread] = useState([]);
  const [question, setQuestion] = useState("");
  const [isAsking, setIsAsking] = useState(false);

  if (isLoading) {
    return (
      <AppLayout title="Article" subtitle="News Details">
        <div className="app-main">
          <article className="article-wrap page-enter">
            <div className="glass-panel" style={{ padding: "var(--space-10)", textAlign: "center" }}>
              <p style={{ color: "var(--text-secondary)" }}>Loading story…</p>
            </div>
          </article>
        </div>
      </AppLayout>
    );
  }

  if (error) {
    return (
      <AppLayout title="Article" subtitle="News Details">
        <div className="app-main">
          <article className="article-wrap page-enter">
            <div className="glass-panel" style={{ padding: "var(--space-10)", textAlign: "center" }}>
              <h2 style={{ marginBottom: "var(--space-3)" }}>Couldn't load this story</h2>
              <p style={{ color: "var(--text-secondary)", marginBottom: "var(--space-6)" }}>
                Something went wrong reaching the server. Please try again in a moment.
              </p>
              <Link to="/dashboard" className="btn btn-primary">Back to Dashboard</Link>
            </div>
          </article>
        </div>
      </AppLayout>
    );
  }

  if (notFound || !article) {
    return (
      <AppLayout title="Article" subtitle="News Details" chatIntro={[{ from: "ai", text: "Want me to compare this story with similar coverage from other sources?" }]}>
        <div className="app-main">
          <article className="article-wrap page-enter">
            <div className="glass-panel" style={{ padding: "var(--space-10)", textAlign: "center" }}>
              <h2 style={{ marginBottom: "var(--space-3)" }}>Story not found</h2>
              <p style={{ color: "var(--text-secondary)", marginBottom: "var(--space-6)" }}>
                This article may have been removed or the link is incorrect.
              </p>
              <Link to="/dashboard" className="btn btn-primary">Back to Dashboard</Link>
            </div>
          </article>
        </div>
      </AppLayout>
    );
  }

  const isBookmarked = has(article.id);
  const sourceInitial = article.source.charAt(0);
  const original = buildOriginalArticle(article);
  const body = original.paragraphs;
  const related = NewsData.related(article, mergeById(articles, categoryPool));
  const readMins = Math.max(2, Math.round((body.join(" ").split(" ").length || 1) / 200));

  const askQuestion = async (q) => {
    if (!q.trim() || isAsking) return;
    const userMsg = q.trim();
    setThread((prev) => [...prev, { from: "user", text: userMsg }]);
    setIsAsking(true);
    try {
      const res = await fetch("/api/assistant/article", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ articleId: article.id, message: userMsg }),
      });
      const data = await res.json();
      if (data.success) {
        setThread((prev) => [...prev, { from: "ai", text: data.reply }]);
      } else {
        setThread((prev) => [...prev, { from: "ai", text: data.error || "Sorry, I couldn't answer that right now." }]);
      }
    } catch {
      setThread((prev) => [...prev, { from: "ai", text: "Sorry, I couldn't reach the assistant right now. Please try again." }]);
    } finally {
      setIsAsking(false);
    }
  };

  // Account-required action. Signed in -> persist the toggle to the user's
  // Supabase bookmarks. Logged out -> open the account prompt; the article
  // stays fully readable, nothing is saved and no redirect occurs.
  const handleBookmark = () => {
    if (!user) {
      openAccountPrompt();
      return;
    }
    showToast(isBookmarked ? "Removed from saved" : "Saved to your library", "success");
    toggle(article.id);
  };

  const handleShare = () => shareArticle(article, showToast);

  return (
    <AppLayout
      title="Article"
      subtitle="News Details"
      chatIntro={[{ from: "ai", text: "Want me to compare this story with similar coverage from other sources?" }]}
    >
      <article className="article-wrap page-enter">
        <Link to="/dashboard" className="back-link"><Icon name="arrow-left" /> Back to Dashboard</Link>

        <div className="article-badges">
          <span className="badge-category badge-category--static">
            <Icon name={NewsData.categoryIcon(article.category)} />
            {NewsData.categoryLabel(article.category)}
          </span>
          <span className="badge-sentiment" data-sentiment={article.sentiment}>
            <Icon name={SENTIMENT_ICON[article.sentiment]} />
            {article.sentiment[0].toUpperCase() + article.sentiment.slice(1)}
          </span>
          <TrustBadge trust={article.trust} />
        </div>

        <h1 className="article-title font-display">{article.title}</h1>

        <div className="article-meta-row">
          <div className="source-info">
            <span className="source-info__mark">{sourceInitial}</span>
            <div>
              <b>{article.source}</b>
              <span>{NewsData.countryLabel(article.country)} · {timeAgo(article.publishedAt)} · {readMins} min read</span>
            </div>
          </div>
          <div className="article-actions">
            <button className={`btn-icon ${isBookmarked ? "is-active" : ""}`} aria-label="Bookmark" onClick={handleBookmark}>
              <Icon name="bookmark" />
            </button>
            <button className="btn-icon" aria-label="Share" onClick={handleShare}>
              <Icon name="share-2" />
            </button>
            {article.url ? (
              <a href={article.url} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm">
                <Icon name="external-link" /> Original source
              </a>
            ) : null}
          </div>
        </div>

        <div className="article-cover">
          <img src={article.cover} alt={article.title} />
        </div>

        {/* ---- AI briefing: THE GIST → WHY IT MATTERS → WHAT'S CONNECTED →
            MARKET & TECHNOLOGY IMPACT. Every block is grounded in this
            article's own enrichment fields; a field the model couldn't
            answer honestly is null and renders an explicit unavailable
            state rather than fabricated filler. ---- */}
        <section className="article-briefing" aria-label="AI briefing">
          <div className="article-briefing__head">
            <span className="ai-label"><Icon name="sparkles" /> AI briefing</span>
            <span className="article-briefing__disclaimer">Generated from this article — always read the original for the full story.</span>
          </div>

          <div className="ai-toggle-panel glass-panel">
            <div className="ai-toggle-panel__head">
              <span className="briefing-block__label">The gist</span>
              <div className="ai-toggle-group">
                <button className={aiMode === "summary" ? "is-active" : ""} onClick={() => setAiMode("summary")}>
                  AI Summary
                </button>
                <button className={aiMode === "simple" ? "is-active" : ""} onClick={() => setAiMode("simple")}>
                  Explain Like I'm 15
                </button>
              </div>
            </div>
            <p className="ai-toggle-panel__text">{aiMode === "simple" ? article.aiSimple : article.aiSummary}</p>
          </div>

          <div className="briefing-grid">
            {BRIEFING_BLOCKS.map(({ key, label, field }) => {
              const text = article[field];
              return (
                <div className="briefing-block glass-panel" key={key}>
                  <span className="briefing-block__label">{label}</span>
                  {text ? (
                    <p className="briefing-block__text">{text}</p>
                  ) : (
                    <p className="briefing-block__text briefing-block__text--empty">
                      Not available for this story.
                    </p>
                  )}
                </div>
              );
            })}
          </div>

        {article.trust && (
          <div className="factcheck-panel glass-panel">
            <div className="factcheck-panel__head">
              <TrustBadge trust={article.trust} />
              <span className="factcheck-panel__source">
                {article.trust.source === "ai+google"
                  ? "AI analysis + Google Fact Check Tools"
                  : article.trust.source === "ai-only"
                  ? "AI analysis only — no matching published fact-check found"
                  : "Fact-check unavailable"}
              </span>
            </div>

            {article.trust.aiReasoning && (
              <p className="factcheck-panel__reasoning">{article.trust.aiReasoning}</p>
            )}

            {article.trust.googleMatches?.length > 0 && (
              <div className="factcheck-panel__matches">
                <span className="factcheck-panel__matches-label">Related fact-checks</span>
                {article.trust.googleMatches.map((match, i) => (
                  <a href={match.url} target="_blank" rel="noreferrer" className="factcheck-match" key={i}>
                    <span className="factcheck-match__publisher">{match.publisher}</span>
                    <span className="factcheck-match__rating">{match.rating}</span>
                  </a>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="ask-ai-inline glass-panel">
          <div className="ask-ai-inline__head">
            <span className="icon"><Icon name="bot" /></span>
            <div>
              <h3>Ask AI about this story</h3>
              <p>Get grounded answers based on this article</p>
            </div>
          </div>
          <div className="ask-ai-chips">
            {ASK_AI_CHIPS.map((chip) => (
              <button className="ask-ai-chip" key={chip} onClick={() => askQuestion(chip)} disabled={isAsking}>
                {chip === "Who is affected by this?" ? "Who is affected?" : chip}
              </button>
            ))}
          </div>
          <div className="ask-ai-inline__thread">
            {thread.map((bubble, i) => (
              <div className={`chat-bubble chat-bubble--${bubble.from}`} key={i}>{bubble.text}</div>
            ))}
            {isAsking && (
              <div className="chat-bubble chat-bubble--ai">
                <div className="typing-indicator"><span></span><span></span><span></span></div>
              </div>
            )}
          </div>
          <form
            className="ask-ai-inline__form"
            onSubmit={(e) => {
              e.preventDefault();
              askQuestion(question);
              setQuestion("");
            }}
          >
            <input
              type="text"
              placeholder="Ask a follow-up question..."
              autoComplete="off"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              disabled={isAsking}
            />
            <button type="submit" className="btn btn-primary" disabled={isAsking}><Icon name="send" /></button>
          </form>
        </div>
        </section>

        {/* ---- ORIGINAL ARTICLE: publisher content only, clearly separate from
            the AI briefing above. Never filled with AI text. ---- */}
        <section className="article-original" aria-label="Original article">
          <div className="article-original__head">
            <span className="article-original__label">The full story</span>
            <span className="article-original__by">Original reporting by {article.source}</span>
          </div>

          {body.length > 0 ? (
            <div className="article-body">
              {body.map((p, i) => <p key={i}>{p}</p>)}
            </div>
          ) : (
            <p className="article-original__notice">
              The full text of this story isn't available through our news provider.
            </p>
          )}

          {original.status !== "full" && body.length > 0 && (
            <p className="article-original__notice">
              Our news provider only supplied an excerpt of this story, not the full article.
            </p>
          )}

          <div className="article-source-link glass-panel">
            <p>Reported by <strong>{article.source}</strong>. NextTech Daily summarizes and simplifies — always available to read in full from the original publisher.</p>
            {article.url ? (
              <a href={article.url} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm" style={{ flexShrink: 0 }}>
                Read original <Icon name="external-link" />
              </a>
            ) : null}
          </div>
        </section>

        {related.length > 0 && (
          <div className="related-section">
            <h2>Related stories</h2>
            <div className="related-grid">
              {related.map((a) => (
                <NewsCard article={a} compact key={a.id} />
              ))}
            </div>
          </div>
        )}
      </article>
    </AppLayout>
  );
}