import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test, { after } from "node:test";

process.env.REEBS_SKIP_ENV_FILES = "true";
const handlerUrl = new URL("./vendors.js", import.meta.url).href;
const key = "__vendorHandlerFixture";
let state;

const vendorRow = {
  id: 3,
  name: "Accra Party Supplies",
  contactName: "Kofi",
  email: "kofi@example.com",
  phone: "+233 20 000 0000",
  mobileMoneyNumber: "0200000000",
  address: "Osu",
  bankName: "Bank",
  bankAccount: "0000000000",
  leadTimeDays: 3,
  suppliedItems: ["balloons"],
  notes: "Pays on delivery",
};

globalThis[key] = {
  query: async (sql, values) => {
    const text = sql.replace(/\s+/g, " ").trim();
    state.calls.push({ sql: text, values });
    if (/information_schema\.columns/.test(text)) return { rowCount: 1, rows: [{ "?column?": 1 }] };
    if (/^SELECT v\.id, v\.name, v\."contactName"/.test(text)) return { rowCount: 1, rows: [vendorRow] };
    if (/^SELECT l\."vendorId"/.test(text)) return { rowCount: 1, rows: [{ vendorId: 3, productCount: 2, productNames: ["Balloon arch", "Foil balloon"] }] };
    if (/^UPDATE "vendor"/.test(text)) return { rowCount: state.updateRowCount ?? 1, rows: [{ ...vendorRow, id: values.at(-2) }] };
    if (/^INSERT INTO "vendor"/.test(text)) return { rowCount: 1, rows: [{ ...vendorRow, id: 4 }] };
    if (/^SELECT \* FROM "vendor"/.test(text)) return { rowCount: state.current ? 1 : 0, rows: state.current ? [state.current] : [] };
    return { rowCount: 0, rows: [] };
  },
  auth: async () => ({ authUser: { id: 9, role: "admin", fullName: "Test Admin" }, organizationId: 7 }),
  audit: async (_client, data) => {
    state.calls.push({ sql: `AUDIT ${data.action}`, values: data });
    if (state.auditFails) throw new Error("audit insert failed");
  },
};

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === handlerUrl) {
      const source = {
        pg: `export class Client { async connect() {} async end() {} query(...a) { return globalThis.${key}.query(...a); } }`,
        "./_shared/internalApi.js": `export const requirePermission = globalThis.${key}.auth; export const hasPermission = () => true; export const respond = (_event, statusCode, body) => ({ statusCode, body: JSON.stringify(body) });`,
        "./_shared/auditLog.js": `export const writeAuditLog = globalThis.${key}.audit; export const getEventHeader = () => 'test-request'; export const getEventIpAddress = () => '127.0.0.1';`,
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

const reset = (extra = {}) => {
  state = { calls: [], ...extra };
};
const send = (httpMethod, body) => handler({ httpMethod, body: body === undefined ? undefined : JSON.stringify(body) });

const WRITE = /^(INSERT|UPDATE|DELETE)\b/;

test("reading vendors writes nothing (SU-01)", async () => {
  reset();
  const response = await send("GET");
  assert.equal(response.statusCode, 200);
  const [vendor] = JSON.parse(response.body);
  assert.equal(vendor.products, 2);
  assert.deepEqual(state.calls.filter(({ sql }) => WRITE.test(sql)).map(({ sql }) => sql), []);
  assert.equal(state.calls.some(({ sql }) => /productVendorLink/.test(sql) && WRITE.test(sql)), false);
});
