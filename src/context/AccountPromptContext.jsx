import { createContext, useCallback, useContext, useState } from "react";

/**
 * Drives the "Sign in to save this story" account prompt.
 *
 * Reading news is always public; only genuinely account-dependent actions
 * (e.g. bookmarking) call openAccountPrompt() instead of performing the
 * action. This never blocks the page or redirects — it opens a dismissible
 * prompt and leaves the article fully readable. There is no real
 * authentication yet, so the prompt only points to the (real UI, no fake
 * auth) /login route; it does not sign anyone in.
 */
const AccountPromptContext = createContext(null);

export function AccountPromptProvider({ children }) {
  const [state, setState] = useState({ open: false, title: "", body: "" });

  const openAccountPrompt = useCallback((options = {}) => {
    setState({
      open: true,
      title: options.title || "Sign in to save this story",
      body:
        options.body ||
        "Create an account or sign in to keep your saved stories.",
    });
  }, []);

  const closeAccountPrompt = useCallback(() => {
    setState((s) => ({ ...s, open: false }));
  }, []);

  return (
    <AccountPromptContext.Provider
      value={{ ...state, openAccountPrompt, closeAccountPrompt }}
    >
      {children}
    </AccountPromptContext.Provider>
  );
}

export function useAccountPrompt() {
  const ctx = useContext(AccountPromptContext);
  if (!ctx)
    throw new Error("useAccountPrompt must be used within an AccountPromptProvider");
  return ctx;
}
