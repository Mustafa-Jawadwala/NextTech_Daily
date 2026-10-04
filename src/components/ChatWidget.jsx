import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import Icon from "./Icon";
import { FAB_SIZE, MOBILE_QUERY, clampPosition, createDragSession } from "../lib/fabDrag";

// Where the user last dropped the button. Module-level (in memory only) so the
// position survives moving between pages — each page mounts its own widget —
// without adding any storage. null = the default spot above the Profile tab.
let savedPosition = null;

export default function ChatWidget({ intro = [] }) {
  const [isOpen, setIsOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== "undefined" && window.matchMedia(MOBILE_QUERY).matches
  );
  const [pos, setPos] = useState(savedPosition);
  const [isDragging, setIsDragging] = useState(false);
  const panelRef = useRef(null);
  const fabRef = useRef(null);
  const sessionRef = useRef(null);
  const suppressClickRef = useRef(false);

  // Track the mobile breakpoint; keep a dragged button fully on screen when the
  // viewport changes (rotation, browser bars showing/hiding).
  useEffect(() => {
    const mq = window.matchMedia(MOBILE_QUERY);
    const onChange = () => setIsMobile(mq.matches);
    mq.addEventListener("change", onChange);
    const onResize = () => {
      setPos((p) => {
        if (!p) return p;
        const next = clampPosition(p, FAB_SIZE, window.innerWidth, window.innerHeight);
        savedPosition = next;
        return next;
      });
    };
    window.addEventListener("resize", onResize);
    return () => {
      mq.removeEventListener("change", onChange);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  // Mobile only. A press that travels less than the threshold is a TAP and its
  // click opens the Assistant as before; a longer move drags the button.
  const onPointerDown = (e) => {
    suppressClickRef.current = false;
    if (!isMobile || (e.pointerType === "mouse" && e.button !== 0)) return;
    const rect = fabRef.current.getBoundingClientRect();
    sessionRef.current = createDragSession(
      { pointerX: e.clientX, pointerY: e.clientY, left: rect.left, top: rect.top },
      FAB_SIZE,
      window.innerWidth,
      window.innerHeight
    );
    fabRef.current.setPointerCapture?.(e.pointerId);
  };

  const onPointerMove = (e) => {
    const session = sessionRef.current;
    if (!session) return;
    const { dragging, pos: next } = session.move(e.clientX, e.clientY);
    if (!dragging) return;
    setIsDragging(true);
    setPos(next);
  };

  const endGesture = (e) => {
    const session = sessionRef.current;
    sessionRef.current = null;
    if (fabRef.current?.hasPointerCapture?.(e.pointerId)) fabRef.current.releasePointerCapture(e.pointerId);
    if (session?.dragging) {
      // The click that follows a drag must not open the Assistant.
      suppressClickRef.current = true;
      setIsDragging(false);
      setPos((p) => {
        savedPosition = p;
        return p;
      });
    }
  };

  const onFabClick = () => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    setIsOpen((v) => !v);
  };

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
      <button
        className={`chat-fab${isDragging ? " is-dragging" : ""}`}
        aria-label="Open AI chat"
        ref={fabRef}
        style={isMobile && pos ? { left: pos.x, top: pos.y, right: "auto", bottom: "auto" } : undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endGesture}
        onPointerCancel={endGesture}
        onClick={onFabClick}
      >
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
