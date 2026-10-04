/**
 * Focused tests for the shared auth validation utility (pure functions, no
 * React / Supabase / import.meta). Run with:
 *   node src/lib/authValidation.test.mjs
 */
import { isValidEmail, validatePassword, PASSWORD_MIN_LENGTH } from "./authValidation.js";

let passed = 0, failed = 0;
function assert(cond, msg) {
  if (cond) { passed++; console.log(`  PASS: ${msg}`); }
  else { failed++; console.error(`  FAIL: ${msg}`); }
}

console.log("Running authValidation tests...\n");

console.log("=== Email format ===");
for (const good of ["you@example.com", "a.b+tag@sub.domain.co", "x@y.io"]) {
  assert(isValidEmail(good), `accepts valid email: ${good}`);
}
for (const bad of ["not-an-email", "no-at.com", "a@b", "a@@b.com", "a b@c.com", "", "   ", null, undefined, 42]) {
  assert(!isValidEmail(bad), `rejects invalid email: ${JSON.stringify(bad)}`);
}
assert(isValidEmail("  you@example.com  "), "trims surrounding whitespace before validating");

console.log("\n=== Password policy ===");
assert(PASSWORD_MIN_LENGTH >= 8, "minimum length is at least 8");
assert(validatePassword("Aa1!aaaa").valid, "accepts a password meeting every rule");

const weak = validatePassword("password"); // no upper, no digit, no symbol
assert(!weak.valid, "rejects an all-lowercase password");
assert(weak.failed.some((r) => r.id === "upper"), "flags the missing uppercase rule");
assert(weak.failed.some((r) => r.id === "digit"), "flags the missing digit rule");
assert(weak.failed.some((r) => r.id === "symbol"), "flags the missing symbol rule");

assert(!validatePassword("Aa1!").valid, "rejects a too-short password even if all classes present");
assert(!validatePassword("").valid, "rejects an empty password");
assert(!validatePassword(null).valid, "rejects a non-string password safely");

const partial = validatePassword("Aa1aaaaa"); // missing symbol only
assert(!partial.valid, "rejects a password missing only the symbol");
assert(partial.failed.length === 1 && partial.failed[0].id === "symbol",
  "reports exactly the one failing rule (symbol)");

console.log("\n" + "=".repeat(60));
console.log(`RESULTS: ${passed}/${passed + failed} passed, ${failed} failed`);
if (failed > 0) { console.error("❌ SOME TESTS FAILED"); process.exit(1); }
console.log("✅ ALL authValidation TESTS PASSED");
