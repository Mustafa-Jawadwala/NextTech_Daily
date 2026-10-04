/**
 * Shared auth input validation — ONE source of truth for email format and the
 * password policy, imported by Signup, Login, Forgot/Reset password, and the
 * Settings change-password form so the rules can never drift apart again.
 *
 * The password policy here MUST match what the Supabase project enforces
 * server-side (lowercase + uppercase + digit + symbol). Supabase remains the
 * final authority; this is the client-side mirror so users get instant,
 * accurate feedback instead of a raw provider rejection. If the Supabase
 * Dashboard password policy changes, update PASSWORD_RULES to match.
 */

// Minimum length enforced client-side. Must be >= the Supabase project's
// configured minimum so the client never accepts a password the server rejects.
export const PASSWORD_MIN_LENGTH = 8;

// Reasonable, non-restrictive email check: a single @, non-empty local and
// domain parts, and a dotted TLD. Deliberately NOT an exhaustive RFC 5322
// regex — Supabase is the final authority and over-strict patterns reject
// legitimate addresses.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(value) {
  return typeof value === "string" && EMAIL_RE.test(value.trim());
}

/**
 * Each rule is independently checkable so the UI can render a live checklist.
 * Keep labels short — they are shown verbatim near the password field.
 */
export const PASSWORD_RULES = [
  { id: "length", label: `At least ${PASSWORD_MIN_LENGTH} characters`, test: (v) => v.length >= PASSWORD_MIN_LENGTH },
  { id: "lower", label: "One lowercase letter", test: (v) => /[a-z]/.test(v) },
  { id: "upper", label: "One uppercase letter", test: (v) => /[A-Z]/.test(v) },
  { id: "digit", label: "One number", test: (v) => /\d/.test(v) },
  { id: "symbol", label: "One symbol (!@#$…)", test: (v) => /[^A-Za-z0-9]/.test(v) },
];

/**
 * Validate a password against every rule. Returns which rules passed/failed so
 * callers can both gate submission and render per-rule feedback.
 */
export function validatePassword(value) {
  const pwd = typeof value === "string" ? value : "";
  const results = PASSWORD_RULES.map((r) => ({ id: r.id, label: r.label, ok: r.test(pwd) }));
  const failed = results.filter((r) => !r.ok);
  return { valid: failed.length === 0, results, failed };
}
