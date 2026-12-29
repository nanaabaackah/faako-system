import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test, { after, beforeEach } from "node:test";

process.env.REEBS_SKIP_ENV_FILES = "true";
const key = "__reebsResetLockoutTest";
let fixture;

globalThis[key] = {
  Client: class {
    async connect() {}
    async end() {}
    async query(sql, params = []) {
      const text = String(sql);
      fixture.queries.push({ text, params });
      if (/UPDATE "userPasswordResetToken"/.test(text)) {
        return fixture.tokenValid
          ? { rowCount: 1, rows: [{ userId: 12, organizationId: 1, expiresAt: new Date() }] }
          : { rowCount: 0, rows: [] };
      }
      if (/UPDATE "user"\s+SET "password"/.test(text)) {
        return { rowCount: 1, rows: [{ id: 12 }] };
      }
      return { rowCount: 0, rows: [] };
    }
  },
};

const handlerUrl = new URL("./resetPassword.js", import.meta.url).href;
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === handlerUrl && specifier === "pg") {
      const source = `export const Client = globalThis.${key}.Client;`;
      return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
let handler;
try {
  ({ handler } = await import("./resetPassword.js"));
} finally {
  hooks.deregister();
}
after(() => { delete globalThis[key]; });
beforeEach(() => { fixture = { queries: [], tokenValid: true }; });

const reset = () => handler({
  httpMethod: "POST",
  headers: { origin: "http://localhost:5174" },
  body: JSON.stringify({ token: "reset-token", password: "a-new-password-2026" }),
});

const lockoutCleared = () => fixture.queries.some(({ text, params }) =>
  /UPDATE "user" SET "loginAttempts" = 0, "lockedUntil" = NULL WHERE id = \$1/.test(text)
  && params[0] === 12);
const failureWindowCleared = () => fixture.queries.some(({ text, params }) =>
  /DELETE FROM "apiRateLimitWindow"\s+WHERE "scope" = \$1\s+AND "identifier" = \$2/.test(text)
  && params[0] === "login:failures:user" && params[1] === "12");

test("a completed password reset unlocks the account", async () => {
  const response = await reset();
  assert.equal(response.statusCode, 200);
  assert.equal(lockoutCleared(), true);
  assert.equal(failureWindowCleared(), true);
});

test("an invalid reset link leaves the lock alone", async () => {
  fixture.tokenValid = false;
  const response = await reset();
  assert.equal(response.statusCode, 400);
  assert.equal(lockoutCleared(), false);
  assert.equal(failureWindowCleared(), false);
});
