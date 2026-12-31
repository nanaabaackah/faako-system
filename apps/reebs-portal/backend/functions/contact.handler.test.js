import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test, { after } from "node:test";

process.env.REEBS_SKIP_ENV_FILES = "true";
const handlerUrl = new URL("./contact.js", import.meta.url).href;
const key = "__contactHandlerFixture";
let state;

globalThis[key] = {
  save: async (_client, organizationId, details, auditContext) => {
    state.saved = { organizationId, details, auditContext };
    if (state.saveFails) throw new Error("database unavailable");
    return { customer: { id: 42 }, request: { id: 15 } };
  },
  send: async (message) => {
    state.email = message;
    if (state.emailFails) throw new Error("Email send failed (401).");
    return state.emailSkipped ? { skipped: true, reason: "disabled" } : { ok: true };
  },
  log: (level, bindings, obj, msg) => {
    state.logs = state.logs || [];
    state.logs.push({ level, bindings, obj, msg });
  },
};

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === handlerUrl) {
      const source = {
        "./_shared/databaseClient.js": "export const createDatabaseClient = () => ({ async end() {}, async query() { return { rows: [] }; } });",
        "./_shared/logger.js": `const make = (bindings) => ({ info() {}, debug() {}, warn: (o, m) => globalThis.${key}.log("warn", bindings, o, m), error: (o, m) => globalThis.${key}.log("error", bindings, o, m), child: (b) => make({ ...bindings, ...b }) }); export const createLogger = (name) => make({ name });`,
        "./_shared/crmContact.js": `export const createCrmContactRequest = (...a) => globalThis.${key}.save(...a);`,
        "./_shared/email.js": `export const sendNotificationEmail = (...a) => globalThis.${key}.send(...a); export const getNotificationCatchallEmail = () => "team@example.com";`,
        "./_shared/organization.js": "export const resolveConfiguredPublicOrganizationId = async () => 1;",
        "./_shared/requestRateLimit.js": "export const applyWindowRateLimit = async () => ({ allowed: true }); export const getRequestClientIp = () => '203.0.113.9';",
        "./_shared/http.js": "export const json = (_event, statusCode, body) => ({ statusCode, body: JSON.stringify(body) }); export const isCrossSiteBrowserRequest = () => false;",
      }[specifier];
      if (source) return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
const { handler } = await import(handlerUrl);
after(() => {
  hooks.deregister();
  delete globalThis[key];
});

const submit = () => handler({
  httpMethod: "POST",
  headers: { "content-type": "application/json", "x-request-id": "req-1" },
  body: JSON.stringify({
    name: "Ama Mensah",
    email: "ama@example.com",
    phone: "0240000000",
    topic: "Bouncy castle",
    message: "Do you have a castle free on Saturday?",
  }),
});

test("a saved brief is reported as received when the staff email fails (CS-13)", async () => {
  state = { emailFails: true };
  const response = await submit();
  assert.equal(response.statusCode, 200);
  const body = JSON.parse(response.body);
  assert.equal(body.ok, true);
  assert.equal(body.requestId, 15);
  assert.equal(body.emailFailed, true);
  assert.match(body.message, /saved/);
});

test("a brief that could not be saved is still reported as an error", async () => {
  state = { saveFails: true };
  const response = await submit();
  assert.equal(response.statusCode, 500);
  assert.equal(state.email, undefined, "no email is sent for an unsaved brief");
});

test("a saved and emailed brief returns its request ID, with the audit context (CS-03)", async () => {
  state = {};
  const response = await submit();
  assert.equal(response.statusCode, 200);
  assert.equal(JSON.parse(response.body).requestId, 15);
  assert.deepEqual(state.saved.auditContext, {
    source: "website",
    actorLabel: "Website enquiry",
    requestId: "req-1",
    ipAddress: "203.0.113.9",
  });
});

test("failures are logged with the request ID and without the visitor's details (CS-11)", async () => {
  for (const failure of [{ saveFails: true }, { emailFails: true }]) {
    state = { ...failure };
    await submit();
    const [entry] = state.logs.filter((log) => log.level === "error");
    assert.ok(entry, "the failure is logged");
    assert.equal(entry.bindings.requestId, "req-1");
    assert.match(entry.obj.eventName, /^contact\./);
    const logged = JSON.stringify({ ...entry, obj: { ...entry.obj, err: String(entry.obj.err?.message) } });
    for (const detail of ["Ama Mensah", "ama@example.com", "0240000000", "castle free"]) {
      assert.equal(logged.includes(detail), false, `${detail} is not logged`);
    }
  }
});
