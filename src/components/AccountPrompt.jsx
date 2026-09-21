import { useEffect } from "react";
import { Link } from "react-router-dom";
import Icon from "./Icon";
import { useAccountPrompt } from "../context/AccountPromptContext";

/**
 * Dismissible account prompt shown when an anonymous visitor triggers an
 * account-dependent action (bookmarking). It never blocks reading: the
 * article stays fully visible behind it, and "Continue reading" simply
 * closes it. Sign in / Create account route to /login (real UI, no fake
 * auth). Rendered once at the app root via AppLayout-independent providers.
 */
export default function AccountPrompt() {
  const { open, title, body, closeAccountPrompt } = useAccountPrompt();

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === "Escape") closeAccountPrompt();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, closeAccountPrompt]);

  if (!open) return null;

  return (
    <div
      className="account-prompt__overlay"
      onClick={closeAccountPrompt}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="account-prompt" onClick={(e) => e.stopPropagation()}>
        <button
          className="account-prompt__close"
          aria-label="Close"
          onClick={closeAccountPrompt}
        >
          <Icon name="x" />
        </button>

        <span className="account-prompt__mark">
          <Icon name="bookmark" />
        </span>

        <h2 className="account-prompt__title">{title}</h2>
        <p className="account-prompt__body">{body}</p>

        <div className="account-prompt__actions">
          <Link to="/login" className="btn btn-primary btn-block" onClick={closeAccountPrompt}>
            Sign in
          </Link>
          <Link to="/login" className="btn btn-ghost btn-block" onClick={closeAccountPrompt}>
            Create account
          </Link>
          <button className="btn btn-text account-prompt__dismiss" onClick={closeAccountPrompt}>
            Continue reading
          </button>
        </div>
      </div>
    </div>
  );
}
