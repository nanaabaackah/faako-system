import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("forgot password rate-limits before account lookup and reset creation", async () => {
  const source = await readFile(new URL("./forgotPassword.js", import.meta.url), "utf8");
  const limiterIndex = source.indexOf("await applyWindowRateLimit");
  const lookupIndex = source.indexOf("const result = isUsernameOnly");
  const tokenIndex = source.indexOf("await createPasswordResetToken");

  assert.notEqual(limiterIndex, -1);
  assert.notEqual(lookupIndex, -1);
  assert.notEqual(tokenIndex, -1);
  assert.ok(limiterIndex < lookupIndex, "account lookup must run after the request limiter");
  assert.ok(limiterIndex < tokenIndex, "reset token creation must run after the request limiter");
});

test("forgot password checks global email availability before account lookup", async () => {
  const source = await readFile(new URL("./forgotPassword.js", import.meta.url), "utf8");
  const limiterIndex = source.indexOf("await applyWindowRateLimit");
  const availabilityIndex = source.indexOf("getEmailDeliveryStatus()");
  const lookupIndex = source.indexOf("const result = isUsernameOnly");

  assert.notEqual(availabilityIndex, -1);
  assert.ok(limiterIndex < availabilityIndex, "email availability checks must remain rate-limited");
  assert.ok(availabilityIndex < lookupIndex, "global email availability must be checked before account lookup");
  assert.match(source, /auth\.password_reset\.email_unavailable/);
  assert.match(source, /auth\.password_reset\.email_sent/);
  assert.match(source, /auth\.password_reset\.email_failed/);
});

test("RB-28: reset requests still reach the Superuser, by role rather than a typed-in email", async () => {
  const source = await readFile(new URL("./forgotPassword.js", import.meta.url), "utf8");
  assert.match(source, /LOWER\(role\) IN \('superuser', 'admin'\)/);
  assert.match(source, /import \{ SYSTEM_ADMIN_EMAIL \} from "\.\/_shared\/accessControl\.js";/);
  assert.doesNotMatch(source, /const SYSTEM_ADMIN_EMAIL = "/);
});
