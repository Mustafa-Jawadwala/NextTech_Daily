import { useEffect, useRef, useState } from "react";
import AppLayout from "../components/AppLayout";
import AssistantMessage from "../components/AssistantMessage";
import Icon from "../components/Icon";
import { useNewsFeed } from "../hooks/useNewsFeed";

const STARTER_PROMPTS = ["What's trending today?", "Summarize today's news", "Any business stories?", "What's happening in India?"];

export default function AIAssistant() {
  const { articles } = useNewsFeed();
  const [thread, setThread] = useState([
    { from: "ai", text: "Hi Alex — ask me about any category, country, or what's trending right now." },
  ]);
  const [question, setQuestion] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const threadRef = useRef(null);

  useEffect(() => {
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight, behavior: "smooth" });
  }, [thread]);

  const ask = async (q) => {
    if (!q.trim() || isLoading) return;

    const userMsg = q.trim();
    setQuestion("");
    setThread((prev) => [...prev, { from: "user", text: userMsg }]);
    setIsLoading(true);

    try {
      const response = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: userMsg }),
      });

      const data = await response.json();

      if (data.success) {
        setThread((prev) => [...prev, {
          from: "ai",
          text: data.reply,
          sources: data.sources
        }]);
      } else {
        setThread((prev) => [...prev, { from: "ai", text: data.error || "Sorry, I encountered an error." }]);
      }
    } catch (err) {
      setThread((prev) => [...prev, { from: "ai", text: "Sorry, I couldn't reach the AI Assistant right now. Please try again." }]);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AppLayout title="AI Assistant" subtitle="Ask about any story" hideChatWidget hideFooter>
      <div className="assistant-content page-enter">
        <div className="assistant-thread" ref={threadRef}>
          {thread.map((bubble, i) => (
            <div key={i} className="chat-bubble-container">
              <div className={`chat-bubble chat-bubble--${bubble.from}`}>
                {bubble.from === "ai" ? <AssistantMessage text={bubble.text} /> : bubble.text}
                {bubble.sources && bubble.sources.length > 0 && (
                  <div className="chat-bubble__sources">
                    <div className="sources-label">Sources</div>
                    <div className="sources-list">
                      {bubble.sources.map((s, idx) => (
                        <a key={idx} href={s.url} target="_blank" rel="noopener noreferrer" className="source-link">
                          {s.title} ({s.source})
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ))}
          {isLoading && (
            <div className="chat-bubble chat-bubble--ai">
              <div className="typing-indicator">
                <span></span><span></span><span></span>
              </div>
            </div>
          )}
        </div>

        {thread.length <= 1 && !isLoading && (
          <div className="assistant-prompts">
            {STARTER_PROMPTS.map((prompt) => (
              <button
                className="assistant-prompt-chip"
                key={prompt}
                onClick={() => ask(prompt)}
              >
                {prompt}
              </button>
            ))}
          </div>
        )}

        <form
          className="assistant-input-bar"
          onSubmit={(e) => {
            e.preventDefault();
            ask(question);
          }}
        >
          <input
            type="text"
            placeholder="Ask NextTech Daily anything about today's news..."
            autoComplete="off"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            disabled={isLoading}
          />
          <button type="submit" className="btn btn-primary" disabled={isLoading}>
            {isLoading ? <span className="spinner" /> : <Icon name="send" />}
          </button>
        </form>
      </div>
    </AppLayout>
  );
}
