import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test, { after, afterEach, beforeEach, mock } from "node:test";
import { hashPassword } from "../../utils/passwords.js";

process.env.REEBS_SKIP_ENV_FILES = "true";
const key = "__reebsLoginLockoutTest";
const START = Date.parse("2026-12-24T10:00:00Z");
const FIFTEEN_MINUTES = 15 * 60 * 1000;
let db;

// Just enough of Postgres for login: the rate-limit window table and one user.
const runQuery = (sql, params = []) => {
  const text = String(sql);
  if (/INSERT INTO "apiRateLimitWindow"/.test(text)) {
    const windowKey = params.join("|");
    const hitCount = (db.windows.get(windowKey) || 0) + 1;
    db.windows.set(windowKey, hitCount);
    return { rowCount: 1, rows: [{ hitCount }] };
  }
  if (/DELETE FROM "apiRateLimitWindow"\s+WHERE "scope" = \$1\s+AND "identifier" = \$2/.test(text)) {
    for (const windowKey of [...db.windows.keys()]) {
      if (windowKey.startsWith(`${params[0]}|${params[1]}|`)) db.windows.delete(windowKey);
    }
    return { rowCount: 0, rows: [] };
  }
  if (/FROM "user"\s+WHERE SPLIT_PART/.test(text)) {
    return { rowCount: 1, rows: [{ ...db.user }] };
  }
  if (/UPDATE "user" SET "loginAttempts" = \$1, "lockedUntil" = \$2 WHERE id = \$3/.test(text)) {
    db.user.loginAttempts = params[0];
    db.user.lockedUntil = params[1];
    return { rowCount: 1, rows: [] };
  }
  if (/UPDATE "user" SET "loginAttempts" = 0, "lockedUntil" = NULL WHERE id = \$1/.test(text)) {
    db.user.loginAttempts = 0;
    db.user.lockedUntil = null;
    return { rowCount: 1, rows: [] };
  }
  return { rowCount: 0, rows: [] };
};

globalThis[key] = {
  Client: class {
    async connect() {}
    async end() {}
    async query(sql, params) { return runQuery(sql, params); }
  },
};

const handlerUrl = new URL("./login.js", import.meta.url).href;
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
let clearLoginLockout;
try {
  ({ handler } = await import("./login.js"));
  ({ clearLoginLockout } = await import("./_shared/loginLockout.js"));
} finally {
  hooks.deregister();
}

const passwordHash = await hashPassword("the-right-password");

beforeEach(() => {
  mock.timers.enable({ apis: ["Date"], now: START });
  db = {
    windows: new Map(),
    user: {
      id: 12,
      firstName: "Staging",
      lastName: "Owner",
      fullName: "Staging Owner",
      email: "owner@reebs.test",
      role: "owner",
      organizationId: 1,
      password: passwordHash,
      loginAttempts: 0,
      lockedUntil: null,
    },
  };
});
afterEach(() => { mock.timers.reset(); });
after(() => { delete globalThis[key]; });

const signIn = async (password) => {
  const response = await handler({
    httpMethod: "POST",
    headers: { origin: "http://localhost:5174", "x-forwarded-for": "203.0.113.9" },
    body: JSON.stringify({ email: "owner", password }),
  });
  return { status: response.statusCode, body: JSON.parse(response.body || "{}") };
};

test("old failures stored on the account do not lock it on the next mistake", async () => {
  db.user.loginAttempts = 9;

  const result = await signIn("a-wrong-password");

  assert.equal(result.status, 401);
  assert.equal(db.user.loginAttempts, 1);
  assert.equal(db.user.lockedUntil, null);
});

test("the fifth wrong password in 15 minutes locks the account, even for the right password", async () => {
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    assert.equal((await signIn("a-wrong-password")).status, 401);
    assert.equal(db.user.lockedUntil, null);
  }
  assert.equal((await signIn("a-wrong-password")).status, 401);
  assert.ok(db.user.lockedUntil instanceof Date);

  const whileLocked = await signIn("the-right-password");
  assert.equal(whileLocked.status, 429);
  assert.match(whileLocked.body.error, /Too many failed login attempts/);
});

test("after a lock ends, one wrong password does not lock the account again", async () => {
  for (let attempt = 1; attempt <= 5; attempt += 1) await signIn("a-wrong-password");
  assert.ok(db.user.lockedUntil instanceof Date);

  mock.timers.tick(FIFTEEN_MINUTES + 1000);
  const result = await signIn("a-wrong-password");

  assert.equal(result.status, 401);
  assert.equal(db.user.loginAttempts, 1);
  assert.equal(db.user.lockedUntil, null);
});

test("failures spread over more than 15 minutes do not add up to a lock", async () => {
  for (let attempt = 1; attempt <= 4; attempt += 1) await signIn("a-wrong-password");
  mock.timers.tick(FIFTEEN_MINUTES);
  for (let attempt = 1; attempt <= 4; attempt += 1) await signIn("a-wrong-password");

  assert.equal(db.user.lockedUntil, null);
  assert.equal(db.user.loginAttempts, 4);
});

test("clearing the lockout resets the failure count for the account", async () => {
  for (let attempt = 1; attempt <= 3; attempt += 1) await signIn("a-wrong-password");

  await clearLoginLockout({ query: async (sql, params) => runQuery(sql, params) }, 12);
  await signIn("a-wrong-password");

  assert.equal(db.user.loginAttempts, 1);
  assert.equal(db.user.lockedUntil, null);
});
