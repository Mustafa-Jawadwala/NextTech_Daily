import { useEffect, useRef, useState } from "react";
import AppLayout from "../components/AppLayout";
import Icon from "../components/Icon";
import { buildAssistantReply } from "../lib/assistant";
import { useNewsFeed } from "../hooks/useNewsFeed";

const STARTER_PROMPTS = ["What's trending today?", "Summarize today's news", "Any business stories?", "What's happening in India?"];

export default function AIAssistant() {
  const { articles } = useNewsFeed();
  const [thread, setThread] = useState([
    { from: "ai", text: "Hi Alex — ask me about any category, country, or what's trending right now." },
  ]);
  const [question, setQuestion] = useState("");
  const threadRef = useRef(null);

  useEffect(() => {
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight, behavior: "smooth" });
  }, [thread]);

  const ask = (q) => {
    if (!q.trim()) return;
    setThread((prev) => [...prev, { from: "user", text: q }]);
    setTimeout(() => {
      setThread((prev) => [...prev, { from: "ai", text: buildAssistantReply(q, articles) }]);
    }, 350);
  };

  return (
    <AppLayout title="AI Assistant" subtitle="Ask about any story" hideChatWidget>
      <div className="assistant-content page-enter">
        <div className="assistant-thread" ref={threadRef}>
          {thread.map((bubble, i) => (
            <div className={`chat-bubble chat-bubble--${bubble.from}`} key={i}>{bubble.text}</div>
          ))}
        </div>

        {thread.length <= 1 && (
          <div className="assistant-prompts">
            {STARTER_PROMPTS.map((prompt) => (
              <button className="assistant-prompt-chip" key={prompt} onClick={() => ask(prompt)}>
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
            setQuestion("");
          }}
        >
          <input
            type="text"
            placeholder="Ask NextTech Daily anything about today's news..."
            autoComplete="off"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
          />
          <button type="submit" className="btn btn-primary"><Icon name="send" /></button>
        </form>
      </div>
    </AppLayout>
  );
}
