/**
 * Shared, honest derivation of a user's display name from a Supabase Auth user.
 *
 * Priority:
 *   1. user_metadata.full_name — the name the user gave at signup.
 *   2. A humanized version of the email local-part (before the @), so we never
 *      show a raw email address as if it were a name. "jane.doe@x.com" → "Jane
 *      Doe", "mustafa_j@x.com" → "Mustafa J".
 *   3. A neutral "there" fallback for greetings when nothing is available.
 *
 * Nothing here is fabricated — it only reshapes values the user actually
 * provided. Used by the navbar greeting, the account dropdown, and Profile so
 * the name shown is consistent everywhere.
 */
export function displayNameFromUser(user, fallback = "there") {
  if (!user) return fallback;

  const fullName = user.user_metadata?.full_name;
  if (typeof fullName === "string" && fullName.trim()) {
    return fullName.trim();
  }

  const email = typeof user.email === "string" ? user.email : "";
  const local = email.split("@")[0] || "";
  if (local) {
    const humanized = local
      .replace(/[._-]+/g, " ")
      .trim()
      .split(/\s+/)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ");
    if (humanized) return humanized;
  }

  return fallback;
}
