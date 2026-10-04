/**
 * Focused tests for the auth error mapper. Verifies every required mapping,
 * enumeration-safety, and that raw provider text / secrets never pass through.
 * Run with:  node src/lib/authErrors.test.mjs
 */
import { mapAuthError, AUTH_MESSAGES } from "./authErrors.js";

let passed = 0, failed = 0;
function assert(cond, msg) {
  if (cond) { passed++; console.log(`  PASS: ${msg}`); }
  else { failed++; console.error(`  FAIL: ${msg}`); }
}

console.log("Running authErrors tests...\n");

console.log("=== Mapping by code ===");
assert(mapAuthError({ code: "invalid_credentials" }) === AUTH_MESSAGES.invalidCredentials,
  "invalid_credentials -> 'Invalid email or password.'");
assert(mapAuthError({ code: "weak_password" }) === AUTH_MESSAGES.weakPassword,
  "weak_password -> required-requirements message");
assert(mapAuthError({ code: "user_already_exists" }) === AUTH_MESSAGES.emailExists,
  "user_already_exists -> account-exists message");
assert(mapAuthError({ code: "email_exists" }) === AUTH_MESSAGES.emailExists,
  "email_exists -> account-exists message");
assert(mapAuthError({ code: "email_address_invalid" }) === AUTH_MESSAGES.invalidEmail,
  "email_address_invalid -> valid-email message");
assert(mapAuthError({ code: "over_email_send_rate_limit" }) === AUTH_MESSAGES.rateLimited,
  "over_email_send_rate_limit -> rate-limit message");

console.log("\n=== Mapping by message (no code) ===");
assert(mapAuthError({ message: "Invalid login credentials" }) === AUTH_MESSAGES.invalidCredentials,
  "'Invalid login credentials' -> invalid credentials");
assert(mapAuthError({ message: "User already registered" }) === AUTH_MESSAGES.emailExists,
  "'User already registered' -> account exists");
assert(
  mapAuthError({ message: "Password should contain at least one character of each: ..." }) === AUTH_MESSAGES.weakPassword,
  "raw Supabase weak-password string -> weak-password message (not shown verbatim)");
assert(mapAuthError({ message: "Unable to validate email address: invalid format" }) === AUTH_MESSAGES.invalidEmail,
  "email validation message -> valid-email message");

console.log("\n=== Mapping by HTTP status ===");
assert(mapAuthError({ status: 429 }) === AUTH_MESSAGES.rateLimited, "status 429 -> rate limit");
assert(mapAuthError({ status: 400 }) === AUTH_MESSAGES.invalidCredentials, "status 400 -> invalid credentials");

console.log("\n=== Fallbacks & safety ===");
assert(mapAuthError(null) === AUTH_MESSAGES.generic, "null -> generic message");
assert(mapAuthError({ message: "boom", status: 500 }) === AUTH_MESSAGES.generic, "500 -> generic message");
assert(mapAuthError(new TypeError("Failed to fetch")) === AUTH_MESSAGES.generic, "network error -> generic message");

const secretish = mapAuthError({ message: "project 1043251599926 key AIzaSecret leaked", status: 403 });
assert(!/1043251599926|AIzaSecret/.test(secretish), "never passes through project ids / key fragments");

// All returned strings must be from the known safe set (never raw provider text).
const safeSet = new Set(Object.values(AUTH_MESSAGES));
assert(safeSet.has(mapAuthError({ message: "some brand new provider wording" })),
  "unknown wording resolves to a known safe message, never raw text");

console.log("\n" + "=".repeat(60));
console.log(`RESULTS: ${passed}/${passed + failed} passed, ${failed} failed`);
if (failed > 0) { console.error("❌ SOME TESTS FAILED"); process.exit(1); }
console.log("✅ ALL authErrors TESTS PASSED");
