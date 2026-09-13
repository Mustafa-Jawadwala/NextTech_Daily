import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import Icon from "./Icon";

export default function ChatWidget({ intro = [] }) {
  const [isOpen, setIsOpen] = useState(false);
  const panelRef = useRef(null);
  const fabRef = useRef(null);

  useEffect(() => {
    const onDocClick = (e) => {
      if (
        panelRef.current &&
        !panelRef.current.contains(e.target) &&
        fabRef.current &&
        !fabRef.current.contains(e.target)
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener("click", onDocClick);
    return () => document.removeEventListener("click", onDocClick);
  }, []);

  return (
    <>
      <button className="chat-fab" aria-label="Open AI chat" ref={fabRef} onClick={() => setIsOpen((v) => !v)}>
        <span className="chat-fab__dot" />
        <Icon name="message-circle" />
      </button>

      <div className={`chat-panel ${isOpen ? "is-open" : ""}`} ref={panelRef}>
        <div className="chat-panel__head">
          <span className="icon"><Icon name="sparkles" /></span>
          <div>
            <b>NextTech Daily Assistant</b>
            <p>Ask about any story</p>
          </div>
          <button className="chat-panel__close" aria-label="Close chat" onClick={() => setIsOpen(false)}>
            <Icon name="x" />
          </button>
        </div>
        <div className="chat-panel__body">
          {intro.map((bubble, i) => (
            <div className={`chat-bubble chat-bubble--${bubble.from}`} key={i}>
              {bubble.text}
            </div>
          ))}
        </div>
        <div className="chat-panel__footer">
          <Link to="/ai-assistant" className="btn btn-primary btn-sm btn-block">
            Open full Assistant <Icon name="arrow-right" />
          </Link>
        </div>
      </div>
    </>
  );
}
