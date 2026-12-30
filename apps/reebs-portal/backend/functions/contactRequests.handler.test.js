import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test, { after } from "node:test";

process.env.REEBS_SKIP_ENV_FILES = "true";
const handlerUrl = new URL("./contactRequests.js", import.meta.url).href;
const key = "__contactRequestHandlerFixture";
let state;

globalThis[key] = {
  query: async (sql, values) => {
    state.calls.push({ sql: sql.replace(/\s+/g, " ").trim(), values });
    if (state.failWith && /^UPDATE "contactRequest"/.test(sql.trim())) throw state.failWith;
    if (/^UPDATE "customerActivity"/.test(sql.trim()) && /WHERE id = \$1/.test(sql)) {
      return state.taskFound === false ? { rowCount: 0, rows: [] } : { rowCount: 1, rows: [{ id: values[0], status: "done" }] };
    }
    if (/^UPDATE "contactRequest"/.test(sql.trim())) {
      return { rowCount: 1, rows: [{ id: values[1], customerId: 42, status: values[0] }] };
    }
    return { rowCount: 0, rows: [] };
  },
  auth: async () => ({ authUser: { id: 9, role: "staff" }, organizationId: 7 }),
  log: (level, bindings, obj) => {
    state.logs = state.logs || [];
    state.logs.push({ level, bindings, obj });
  },
};

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === handlerUrl) {
      const source = {
        "./_shared/databaseClient.js": `export const createDatabaseClient = () => ({ async end() {}, query: (...a) => globalThis.${key}.query(...a) });`,
        "./_shared/logger.js": `const make = (bindings) => ({ info() {}, debug() {}, warn: (o, m) => globalThis.${key}.log("warn", bindings, o, m), error: (o, m) => globalThis.${key}.log("error", bindings, o, m), child: (b) => make({ ...bindings, ...b }) }); export const createLogger = (name) => make({ name });`,
        "./_shared/internalApi.js": `export const requireInternalUser = globalThis.${key}.auth; export const respond = (_event, statusCode, body) => ({ statusCode, body: JSON.stringify(body) });`,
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

const patch = (body, headers = {}) => handler({ httpMethod: "PATCH", headers, body: JSON.stringify(body) });
const taskUpdates = () => state.calls.filter(({ sql }) => sql.startsWith('UPDATE "customerActivity"'));

for (const status of ["closed", "converted", "spam"]) {
  test(`marking a request ${status} completes its open follow-up task (CS-08)`, async () => {
    state = { calls: [] };
    const response = await patch({ id: 15, status });
    assert.equal(response.statusCode, 200);

    const [update] = taskUpdates();
    assert.ok(update, "the follow-up task is updated");
    assert.match(update.sql, /SET status = 'done', "completedAt" = NOW\(\)/);
    assert.match(update.sql, /type = 'follow_up_task' AND status = 'open'/);
    assert.deepEqual(update.values, [7, 15], "scoped to the organisation and the request");
    assert.equal(state.calls[0].sql, "BEGIN");
    assert.equal(state.calls.at(-1).sql, "COMMIT");
  });
}

test("a request that is still open keeps its follow-up task", async () => {
  for (const status of ["new", "reviewing", "waiting_customer", "quoted"]) {
    state = { calls: [] };
    assert.equal((await patch({ id: 15, status })).statusCode, 200);
    assert.equal(taskUpdates().length, 0, status);
  }
});

test("staff can mark one open follow-up task done (CS-08)", async () => {
  state = { calls: [] };
  const response = await patch({ taskId: 31 });
  assert.equal(response.statusCode, 200);
  assert.equal(JSON.parse(response.body).task.status, "done");
  const [update] = taskUpdates();
  assert.match(update.sql, /WHERE id = \$1 AND "organizationId" = \$2 AND type = 'follow_up_task' AND status = 'open'/);
  assert.deepEqual(update.values, [31, 7]);
  assert.equal(state.calls.some(({ sql }) => sql.startsWith('UPDATE "contactRequest"')), false);
});

test("a task that is already done or belongs elsewhere is not found", async () => {
  state = { calls: [], taskFound: false };
  assert.equal((await patch({ taskId: 31 })).statusCode, 404);
});

test("a database error's text is not returned to the browser (CS-11)", async () => {
  state = { calls: [], failWith: Object.assign(new Error('relation "contactRequest" does not exist'), { code: "42P01" }) };
  const response = await patch({ id: 15, status: "closed" }, { "x-request-id": "req-9" });
  assert.equal(response.statusCode, 500);
  assert.deepEqual(JSON.parse(response.body), { error: "Unable to process contact requests." });
  const [entry] = state.logs.filter((log) => log.level === "error");
  assert.equal(entry.bindings.requestId, "req-9");
  assert.equal(entry.obj.eventName, "contact_requests.request.failed");
  assert.equal(entry.obj.err, state.failWith, "the real error is kept in the log");
});

test("an organisation check keeps its status and message", async () => {
  state = { calls: [], failWith: Object.assign(new Error("Organization access required."), { statusCode: 403 }) };
  const response = await patch({ id: 15, status: "closed" });
  assert.equal(response.statusCode, 403);
  assert.equal(JSON.parse(response.body).error, "Organization access required.");
});
