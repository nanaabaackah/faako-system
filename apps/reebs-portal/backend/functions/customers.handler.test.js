import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test, { after } from "node:test";

process.env.REEBS_SKIP_ENV_FILES = "true";
const handlerUrl = new URL("./customers.js", import.meta.url).href;
const key = "__coreCustomerHandlerFixture";
let state;

const customerRow = (overrides = {}) => ({
  id: 42,
  reference: "CUS-000042",
  customerType: "individual",
  name: "Ama Mensah",
  email: "ama@example.com",
  phone: "+233 24 000 0000",
  deletedAt: null,
  ...overrides,
});

globalThis[key] = {
  client: () => ({
    async connect() {},
    async end() {},
    async query(sql) {
      if (/^SELECT "updatedAt" FROM "customer"/.test(sql)) {
        state.calls.push("LOCK customer");
        return { rows: [{ updatedAt: state.storedUpdatedAt }] };
      }
      state.calls.push(sql);
      if (/FROM "contactRequest"/.test(sql) && /"customerId" = \$1/.test(sql)) {
        return { rows: state.requests || [] };
      }
      return { rows: [] };
    },
  }),
  auth: async (_client, _event, permission) => {
    state.permission = permission;
    return { authUser: { id: 9, role: state.role, fullName: "Test User" }, organizationId: 7 };
  },
  hasPermission: (user, permission) => {
    if (user.role === "owner" || user.role === "admin") return true;
    return ["customers:read", "customers:write"].includes(permission);
  },
  audit: async (_client, data) => {
    state.calls.push(`AUDIT ${data.action}`);
    if (state.auditFails) throw new Error("audit insert failed");
  },
  repository: {
    findCustomerById: async (_client, _org, _id, options = {}) => {
      state.lookups = [...(state.lookups || []), options];
      return state.current;
    },
    findCustomerDuplicates: async () => state.duplicates || [],
    createCustomer: async () => {
      state.calls.push("INSERT customer");
      if (state.createConflict) throw state.createConflict;
      return customerRow({ id: 43, reference: "CUS-000043" });
    },
    updateCustomer: async () => {
      state.calls.push("UPDATE customer");
      if (state.updateConflict) throw state.updateConflict;
      return state.updated;
    },
    archiveCustomer: async () => {
      state.calls.push("ARCHIVE customer");
      return state.archived;
    },
    reactivateCustomer: async () => {
      state.calls.push("REACTIVATE customer");
      return state.reactivated;
    },
  },
};

const repositoryStub = `
const f = globalThis.${key}.repository;
export const findCustomerById = (...a) => f.findCustomerById(...a);
export const findCustomerDuplicates = (...a) => f.findCustomerDuplicates(...a);
export const updateCustomer = (...a) => f.updateCustomer(...a);
export const archiveCustomer = (...a) => f.archiveCustomer(...a);
export const reactivateCustomer = (...a) => f.reactivateCustomer(...a);
export const createCustomer = (...a) => f.createCustomer(...a);
export const listCustomers = async () => ({ rows: [], total: 0 });
export const listCompactCustomers = async () => [];
`;

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === handlerUrl) {
      const source = {
        "./_shared/databaseClient.js": `export const createDatabaseClient = globalThis.${key}.client;`,
        "./_shared/internalApi.js": `export const requirePermission = globalThis.${key}.auth; export const hasPermission = globalThis.${key}.hasPermission; export const respond = (_event, statusCode, body) => ({ statusCode, body: JSON.stringify(body) });`,
        "./_shared/auditLog.js": `export const writeAuditLog = globalThis.${key}.audit; export const getEventHeader = () => 'test-request'; export const getEventIpAddress = () => '127.0.0.1';`,
        "../modules/customers/customerRepository.js": repositoryStub,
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
  state = {
    role: "admin",
    calls: [],
    current: customerRow(),
    updated: customerRow({ name: "Ama K. Mensah" }),
    archived: customerRow({ deletedAt: new Date() }),
    reactivated: customerRow(),
    ...extra,
  };
};

const send = (httpMethod, body) => handler({ httpMethod, body: JSON.stringify(body), queryStringParameters: {} });

test("an edit and its audit entry commit together (CS-04)", async () => {
  reset();
  const response = await send("PUT", { id: 42, name: "Ama K. Mensah" });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(state.calls, ["BEGIN", "UPDATE customer", "AUDIT CUSTOMER_UPDATED", "COMMIT"]);
});

test("a failed audit write rolls the edit back (CS-04)", async () => {
  reset({ auditFails: true });
  const response = await send("PUT", { id: 42, name: "Ama K. Mensah" });
  assert.equal(response.statusCode, 500);
  assert.deepEqual(state.calls, ["BEGIN", "UPDATE customer", "AUDIT CUSTOMER_UPDATED", "ROLLBACK"]);
});

test("an archive and its audit entry commit together; a failed audit rolls it back", async () => {
  reset();
  assert.equal((await send("DELETE", { id: 42 })).statusCode, 200);
  assert.deepEqual(state.calls, ["BEGIN", "ARCHIVE customer", "AUDIT CUSTOMER_ARCHIVED", "COMMIT"]);

  reset({ auditFails: true });
  assert.equal((await send("DELETE", { id: 42 })).statusCode, 500);
  assert.equal(state.calls.at(-1), "ROLLBACK");
});

test("archiving a missing customer rolls back and writes no audit entry", async () => {
  reset({ archived: null });
  assert.equal((await send("DELETE", { id: 42 })).statusCode, 404);
  assert.deepEqual(state.calls, ["BEGIN", "ARCHIVE customer", "ROLLBACK"]);
});

test("a reactivation and its audit entry commit together; an active customer returns 409", async () => {
  reset({ current: customerRow({ deletedAt: new Date() }) });
  assert.equal((await send("PUT", { id: 42, reactivate: true })).statusCode, 200);
  assert.deepEqual(state.calls, ["BEGIN", "REACTIVATE customer", "AUDIT CUSTOMER_REACTIVATED", "COMMIT"]);

  reset({ reactivated: null });
  assert.equal((await send("PUT", { id: 42, reactivate: true })).statusCode, 409);
  assert.deepEqual(state.calls, ["BEGIN", "REACTIVATE customer", "ROLLBACK"]);
});

const uniqueViolation = () => Object.assign(new Error("duplicate key value violates unique constraint"), {
  code: "23505",
  constraint: "customer_org_normalizedPhone_active_key",
});

test("a create refused by the unique indexes answers 409, not 500 (CS-05)", async () => {
  reset({ createConflict: uniqueViolation() });
  const response = await send("POST", { name: "Ama Mensah", phone: "0240000000" });
  assert.equal(response.statusCode, 409);
  assert.equal(JSON.parse(response.body).code, "CUSTOMER_ALREADY_EXISTS");
  assert.equal(state.calls.at(-1), "ROLLBACK");
});

test("an edit refused by the unique indexes answers 409, not 500 (CS-05)", async () => {
  reset({ updateConflict: uniqueViolation() });
  const response = await send("PUT", { id: 42, phone: "0240000000" });
  assert.equal(response.statusCode, 409);
  assert.deepEqual(state.calls, ["BEGIN", "UPDATE customer", "ROLLBACK"]);
});

test("an edit onto an archived customer's phone or email is refused with a clear message (CS-05)", async () => {
  reset({ duplicates: [customerRow({ id: 7, deletedAt: new Date(), matchReason: "exact_phone" })] });
  const response = await send("PUT", { id: 42, phone: "0240000000" });
  assert.equal(response.statusCode, 409);
  assert.match(JSON.parse(response.body).error, /archived customer/);
  assert.equal(state.calls.includes("UPDATE customer"), false);
});

test("Staff cannot archive or reactivate customers (D2, CS-07)", async () => {
  reset({ role: "staff" });
  const archive = await send("DELETE", { id: 42 });
  assert.equal(archive.statusCode, 403);
  assert.equal(JSON.parse(archive.body).code, "PERMISSION_DENIED");

  reset({ role: "staff", current: customerRow({ deletedAt: new Date() }) });
  assert.equal((await send("PUT", { id: 42, reactivate: true })).statusCode, 403);
  assert.deepEqual(state.calls, [], "nothing was written");
});

test("Staff can still edit customers", async () => {
  reset({ role: "staff" });
  assert.equal((await send("PUT", { id: 42, name: "Ama K. Mensah" })).statusCode, 200);
  assert.ok(state.calls.includes("UPDATE customer"));
});

test("an archived customer's details open, so it can be reviewed before reactivating", async () => {
  reset({ current: customerRow({ deletedAt: new Date("2026-11-01T10:00:00Z") }) });
  const response = await handler({ httpMethod: "GET", queryStringParameters: { id: "42" } });
  assert.equal(response.statusCode, 200);
  assert.equal(state.lookups[0].includeArchived, true);
  const body = JSON.parse(response.body);
  assert.ok(body.customer.deletedAt);
  assert.equal(body.permissions.canArchiveCustomer, true);
});

test("a stale customer edit gets a conflict instead of overwriting (CS-06)", async () => {
  const loadedAt = "2026-12-30T10:00:00.123Z";
  reset({ storedUpdatedAt: new Date("2026-12-30T10:05:00.456Z") });
  const response = await send("PUT", { id: 42, name: "Ama K. Mensah", expectedUpdatedAt: loadedAt });
  assert.equal(response.statusCode, 409);
  assert.equal(JSON.parse(response.body).code, "CUSTOMER_CHANGED");
  assert.deepEqual(state.calls, ["BEGIN", "LOCK customer", "ROLLBACK"]);

  reset({ storedUpdatedAt: new Date(loadedAt) });
  assert.equal((await send("PUT", { id: 42, name: "Ama K. Mensah", expectedUpdatedAt: loadedAt })).statusCode, 200);
  assert.deepEqual(state.calls, ["BEGIN", "LOCK customer", "UPDATE customer", "AUDIT CUSTOMER_UPDATED", "COMMIT"]);

  reset();
  assert.equal((await send("PUT", { id: 42, expectedUpdatedAt: "not a date" })).statusCode, 400);
});

test("customer details include each enquiry's own contact details (CS-02)", async () => {
  reset({ requests: [{ id: 15, source: "contact_form", name: "A. Mensah", email: "other@example.com", phone: "0241112222" }] });
  const response = await handler({ httpMethod: "GET", queryStringParameters: { id: "42" } });
  const [request] = JSON.parse(response.body).contactRequests;
  assert.deepEqual(
    { name: request.name, email: request.email, phone: request.phone, source: request.source },
    { name: "A. Mensah", email: "other@example.com", phone: "0241112222", source: "contact_form" }
  );
  const sql = state.calls.find((call) => /FROM "contactRequest"/.test(call));
  assert.match(sql, /name, email, phone/);
});
