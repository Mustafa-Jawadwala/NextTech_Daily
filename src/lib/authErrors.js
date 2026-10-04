/**
 * ONE place that turns a Supabase AuthError (or any thrown auth failure) into a
 * safe, friendly, user-facing string. Imported by Login, Signup, Forgot/Reset
 * password, and the Settings change-password form so no screen ever shows a raw
 * provider message, a project id, an internal code, or a stack trace.
 *
 * Design rules:
 * - Enumeration-safe: the messages here never confirm whether an email belongs
 *   to an account. (ForgotPassword additionally shows the SAME success state
 *   regardless of outcome — mapping is only used there for hard provider/network
 *   failures, never to say "no such user".)
 * - Deterministic by code first, then by message substring, then by HTTP status,
 *   then a generic fallback — so new/again-worded provider strings still degrade
 *   to a safe generic message instead of leaking the raw text.
 * - Diagnostics (the real error) go to the dev console ONLY, and NEVER include
 *   anything secret: we log the code/status/message, never passwords, tokens,
 *   keys, or session objects (callers must not pass those in).
 */

export const AUTH_MESSAGES = {
  invalidCredentials: "Invalid email or password.",
  weakPassword: "Password does not meet the required requirements.",
  emailExists: "An account with this email already exists. Try signing in instead.",
  invalidEmail: "Please enter a valid email address.",
  rateLimited: "Too many attempts. Please try again later.",
  generic: "Something went wrong. Please try again.",
};

// Supabase AuthApiError `code` values (stable across message wording changes).
const CODE_MAP = {
  invalid_credentials: AUTH_MESSAGES.invalidCredentials,
  weak_password: AUTH_MESSAGES.weakPassword,
  user_already_exists: AUTH_MESSAGES.emailExists,
  email_exists: AUTH_MESSAGES.emailExists,
  user_already_registered: AUTH_MESSAGES.emailExists,
  email_address_invalid: AUTH_MESSAGES.invalidEmail,
  validation_failed: AUTH_MESSAGES.invalidEmail,
  over_request_rate_limit: AUTH_MESSAGES.rateLimited,
  over_email_send_rate_limit: AUTH_MESSAGES.rateLimited,
};

/**
 * @param {unknown} error        The error/AuthError returned or thrown.
 * @param {object}  [opts]
 * @param {string}  [opts.context] A short tag ("login"/"signup"/…) for dev logs.
 * @returns {string} A safe, friendly message from AUTH_MESSAGES.
 */
export function mapAuthError(error, { context } = {}) {
  if (!error) return AUTH_MESSAGES.generic;

  const code = typeof error.code === "string" ? error.code.toLowerCase() : "";
  const status = typeof error.status === "number" ? error.status : undefined;
  const rawMessage = typeof error.message === "string" ? error.message : "";
  const msg = rawMessage.toLowerCase();

  // Dev-only diagnostics — code/status/message only, never secrets.
  if (typeof import.meta !== "undefined" && import.meta.env?.DEV) {
    // eslint-disable-next-line no-console
    console.debug(`[auth${context ? `:${context}` : ""}] error`, { code, status, message: rawMessage });
  }

  // 1) Exact code match (most reliable).
  if (code && CODE_MAP[code]) return CODE_MAP[code];

  // 2) Message substring heuristics (older/edge responses without a code).
  if (/invalid login credentials|invalid credentials/.test(msg)) return AUTH_MESSAGES.invalidCredentials;
  if (/already registered|already exists|already been registered/.test(msg)) return AUTH_MESSAGES.emailExists;
  if (/password/.test(msg) && /(should|must|at least|weak|requirement|contain)/.test(msg))
    return AUTH_MESSAGES.weakPassword;
  if (/(invalid|valid).*email|email.*(invalid|not valid)|unable to validate email/.test(msg))
    return AUTH_MESSAGES.invalidEmail;
  if (/rate limit|too many|rate exceeded/.test(msg)) return AUTH_MESSAGES.rateLimited;

  // 3) HTTP status fallback.
  if (status === 429) return AUTH_MESSAGES.rateLimited;
  if (status === 400 || status === 401 || status === 403) return AUTH_MESSAGES.invalidCredentials;

  // 4) Anything else (network failure, 5xx, unknown) → safe generic.
  return AUTH_MESSAGES.generic;
}
