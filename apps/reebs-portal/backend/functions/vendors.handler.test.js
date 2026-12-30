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
    if (/^SELECT v\.id, v\.name, v\."contactName"/.test(text)) return { rowCount: 1, rows: [vendorRow] };
    if (/^SELECT v\.id, v\.name, COALESCE\(v\."suppliedItems"/.test(text)) {
      return { rowCount: 1, rows: [{ id: 3, name: vendorRow.name, suppliedItems: ["foil balloon"] }] };
    }
    if (/^SELECT id, name, stock FROM "product"/.test(text)) {
      return { rowCount: 2, rows: [{ id: 11, name: "Gold foil balloon", stock: 4 }, { id: 12, name: "Party hat", stock: 9 }] };
    }
    if (/^SELECT l\."vendorId"/.test(text)) return { rowCount: 1, rows: [{ vendorId: 3, productCount: 2, productNames: ["Balloon arch", "Foil balloon"] }] };
    if (/^SELECT id, name, "archivedAt" FROM "vendor"/.test(text)) {
      return { rowCount: (state.duplicates || []).length, rows: state.duplicates || [] };
    }
    if (/^SELECT id, name, "contactName", email, phone, "mobileMoneyNumber"/.test(text)) return { rowCount: 1, rows: [vendorRow] };
    if (/^SELECT id, name, "bankName", "bankAccount", "mobileMoneyNumber" FROM "vendor"/.test(text)) {
      return { rowCount: 1, rows: [{ id: 3, name: vendorRow.name, bankName: "Bank", bankAccount: "0012345678", mobileMoneyNumber: "0241234567" }] };
    }
    if (/FROM "productVendorLink" l JOIN "product" p/.test(text)) {
      return { rowCount: 1, rows: [{ id: 11, name: "Gold foil balloon", sku: "BAL-11", stock: 4, isArchived: false }] };
    }
    if (/^SELECT id FROM "product" WHERE "organizationId" = \$1 AND id = ANY/.test(text)) {
      const rows = state.applyProducts ?? [{ id: 11 }];
      return { rowCount: rows.length, rows };
    }
    if (/^SELECT id FROM "vendor" WHERE "organizationId" = \$1 AND id = ANY/.test(text)) {
      const rows = state.applyVendors ?? [{ id: 3 }];
      return { rowCount: rows.length, rows };
    }
    if (/^SELECT id FROM "vendor" WHERE id = \$1/.test(text)) return { rowCount: state.exists === false ? 0 : 1, rows: [{ id: 3 }] };
    if (/^UPDATE "vendor"/.test(text)) {
      const rowCount = state.updateRowCount ?? 1;
      return { rowCount, rows: rowCount ? [state.updatedRow || vendorRow] : [] };
    }
    if (/^INSERT INTO "vendor"/.test(text)) return { rowCount: 1, rows: [{ ...vendorRow, id: 4 }] };
    if (/^SELECT \* FROM "vendor" WHERE id = \$1 AND "organizationId" = \$2 FOR UPDATE$/.test(text)) {
      return { rowCount: state.current ? 1 : 0, rows: state.current ? [state.current] : [] };
    }
    return { rowCount: 0, rows: [] };
  },
  auth: async (_client, _event, permission) => {
    state.permission = permission;
    if (state.denied) return { errorResponse: { statusCode: 403, body: JSON.stringify({ error: "Forbidden." }) } };
    return { authUser: { id: 9, role: "admin", fullName: "Test Admin" }, organizationId: 7 };
  },
  audit: async (_client, data) => {
    state.calls.push({ sql: `AUDIT ${data.action}`, values: data });
    if (state.auditFails) throw new Error("audit insert failed");
  },
};

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === handlerUrl) {
      const source = {
        "./_shared/databaseClient.js": `export const createDatabaseClient = () => ({ async end() {}, query: (...a) => globalThis.${key}.query(...a) });`,
        "./_shared/logger.js": `const quiet = { info() {}, warn() {}, error() {}, debug() {}, child() { return quiet; } }; export const createLogger = () => quiet;`,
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
  state = { calls: [], current: vendorRow, ...extra };
};
const send = (httpMethod, body) => handler({ httpMethod, body: body === undefined ? undefined : JSON.stringify(body) });

const WRITE = /^(INSERT|UPDATE|DELETE)\b/;

test("no request checks the schema at run time (SU-07)", async () => {
  reset();
  await send("GET");
  await send("PUT", { id: 3, phone: "+233 24 111 1111" });
  assert.equal(state.calls.some(({ sql }) => /information_schema/.test(sql)), false);
});

test("reading vendors writes nothing (SU-01)", async () => {
  reset();
  const response = await send("GET");
  assert.equal(response.statusCode, 200);
  const [vendor] = JSON.parse(response.body);
  assert.equal(vendor.products, 2);
  assert.deepEqual(state.calls.filter(({ sql }) => WRITE.test(sql)).map(({ sql }) => sql), []);
  assert.equal(state.calls.some(({ sql }) => /productVendorLink/.test(sql) && WRITE.test(sql)), false);
});

const vendorUpdate = () => state.calls.find(({ sql }) => sql.startsWith('UPDATE "vendor"'));

test("a partial vendor edit changes only the fields sent (SU-03)", async () => {
  reset();
  const response = await send("PUT", { id: 3, phone: "+233 24 111 1111" });
  assert.equal(response.statusCode, 200);

  const update = vendorUpdate();
  assert.match(update.sql, /SET "phone" = \$1, "updatedAt" = NOW\(\) WHERE id = \$2 AND "organizationId" = \$3/);
  const setClause = update.sql.slice(0, update.sql.indexOf(" WHERE "));
  assert.doesNotMatch(setClause, /bankAccount|mobileMoneyNumber|notes|suppliedItems/);
  assert.deepEqual(update.values, ["+233 24 111 1111", 3, 7]);
});

test("an empty field clears it, but an empty name is refused", async () => {
  reset();
  assert.equal((await send("PUT", { id: 3, notes: "" })).statusCode, 200);
  assert.deepEqual(vendorUpdate().values, [null, 3, 7]);

  reset();
  assert.equal((await send("PUT", { id: 3, name: "  " })).statusCode, 400);
  assert.equal(vendorUpdate(), undefined);
});

test("an edit with no vendor fields is refused", async () => {
  reset();
  assert.equal((await send("PUT", { id: 3 })).statusCode, 400);
  assert.equal(vendorUpdate(), undefined);
});

test("a stale version token gets a conflict instead of overwriting (SU-03)", async () => {
  const expectedUpdatedAt = "2026-12-30T10:00:00.123Z";
  reset({ updateRowCount: 0 });
  const response = await send("PUT", { id: 3, phone: "+233 24 111 1111", expectedUpdatedAt });
  assert.equal(response.statusCode, 409);
  assert.equal(JSON.parse(response.body).code, "VENDOR_CHANGED");
  assert.match(vendorUpdate().sql, /date_trunc\('milliseconds', "updatedAt"\) = \$4::timestamptz/);
  assert.equal(vendorUpdate().values.at(-1), expectedUpdatedAt);

  reset({ updateRowCount: 0, current: null });
  assert.equal((await send("PUT", { id: 3, phone: "+233 24 111 1111", expectedUpdatedAt })).statusCode, 404);
});

const audits = () => state.calls.filter(({ sql }) => sql.startsWith("AUDIT "));
const sqlTrail = () => state.calls.map(({ sql }) => sql.split(" ").slice(0, 3).join(" "));

test("creating a vendor writes an audit entry in the same transaction (SU-02)", async () => {
  reset();
  const response = await send("POST", { ...vendorRow, id: undefined });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(sqlTrail(), [
    "SELECT id, name,", "BEGIN", 'INSERT INTO "vendor"', "AUDIT VENDOR_CREATED", "COMMIT",
  ]);
  const [{ values: audit }] = audits();
  assert.equal(audit.targetType, "vendor");
  assert.equal(audit.organizationId, 7);
  assert.equal(audit.userId, 9);
});

test("an edit audits the changed field names and never bank or Mobile Money values (SU-02)", async () => {
  reset({ updatedRow: { ...vendorRow, bankAccount: "1111111111", mobileMoneyNumber: "0241111111" } });
  const response = await send("PUT", {
    id: 3,
    bankAccount: "1111111111",
    mobileMoneyNumber: "0241111111",
    notes: vendorRow.notes,
  });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(sqlTrail(), [
    "BEGIN", 'SELECT * FROM', 'UPDATE "vendor" SET', "AUDIT VENDOR_UPDATED", "COMMIT",
  ]);
  const [{ values: audit }] = audits();
  assert.deepEqual(audit.metadata, { fields: ["mobileMoneyNumber", "bankAccount"] }, "notes did not change");
  const serialized = JSON.stringify(audit);
  assert.equal(serialized.includes("1111111111"), false);
  assert.equal(serialized.includes("0241111111"), false);
});

test("an edit that changes nothing writes no audit entry", async () => {
  reset();
  assert.equal((await send("PUT", { id: 3, notes: vendorRow.notes })).statusCode, 200);
  assert.equal(audits().length, 0);
});

test("a failed vendor audit write rolls the edit back (SU-02)", async () => {
  reset({ auditFails: true });
  const response = await send("POST", { name: "New supplier" });
  assert.equal(response.statusCode, 500);
  assert.equal(state.calls.at(-1).sql, "ROLLBACK");
});

test("auto-link preview proposes links and writes nothing (SU-05)", async () => {
  reset();
  const response = await send("PATCH", { action: "autolink-preview" });
  assert.equal(response.statusCode, 200);
  const preview = JSON.parse(response.body);
  assert.deepEqual(preview.proposals, [{
    productId: 11,
    productName: "Gold foil balloon",
    stock: 4,
    matches: [{ vendorId: 3, vendorName: "Accra Party Supplies", matchedOn: "foil balloon" }],
  }]);
  assert.deepEqual(state.calls.filter(({ sql }) => WRITE.test(sql) || /^(BEGIN|AUDIT)/.test(sql)), []);
});

test("auto-link applies only the ticked links, with one audit entry, together (SU-05)", async () => {
  reset();
  const response = await send("PATCH", { action: "autolink-apply", links: [{ productId: 11, vendorId: 3 }, { productId: 11, vendorId: 3 }] });
  assert.equal(response.statusCode, 200);
  assert.equal(JSON.parse(response.body).linkedCount, 1, "a repeated link counts once");
  const trail = sqlTrail();
  assert.equal(trail[0], "BEGIN");
  assert.equal(trail.at(-1), "COMMIT");
  assert.ok(trail.indexOf("AUDIT VENDOR_PRODUCTS_LINKED") > 0);
  assert.deepEqual(audits()[0].values.metadata.links, [{ productId: 11, vendorIds: [3] }]);
  assert.equal(state.calls.some(({ sql }) => /FOR UPDATE$/.test(sql) && /"product"/.test(sql)), true, "products are locked");

  reset({ auditFails: true });
  assert.equal((await send("PATCH", { action: "autolink-apply", links: [{ productId: 11, vendorId: 3 }] })).statusCode, 500);
  assert.equal(state.calls.at(-1).sql, "ROLLBACK");
});

test("auto-link apply refuses stale or empty choices and the old one-click action (SU-05)", async () => {
  reset({ applyVendors: [] });
  const stale = await send("PATCH", { action: "autolink-apply", links: [{ productId: 11, vendorId: 3 }] });
  assert.equal(stale.statusCode, 409);
  assert.equal(JSON.parse(stale.body).code, "AUTO_LINK_STALE");
  assert.equal(state.calls.at(-1).sql, "ROLLBACK");
  assert.equal(audits().length, 0);

  reset();
  assert.equal((await send("PATCH", { action: "autolink-apply", links: [] })).statusCode, 400);
  assert.equal((await send("PATCH", { action: "autolink-apply", links: [{ productId: "x", vendorId: 3 }] })).statusCode, 400);

  reset();
  assert.equal((await send("PATCH", { action: "autolink-products" })).statusCode, 400);
  assert.deepEqual(state.calls.filter(({ sql }) => WRITE.test(sql)), []);
});

test("supplier details are checked on the server with the portal's schema (SU-06)", async () => {
  reset();
  const badEmail = await send("POST", { name: "New supplier", email: "not-an-email" });
  assert.equal(badEmail.statusCode, 400);
  assert.equal(JSON.parse(badEmail.body).code, "VALIDATION_FAILED");
  assert.equal(JSON.parse(badEmail.body).issues[0].field, "email");

  for (const leadTimeDays of [400, 2.5, -1, "12 days"]) {
    reset();
    const response = await send("PUT", { id: 3, leadTimeDays });
    assert.equal(response.statusCode, 400, `lead time ${leadTimeDays}`);
    assert.equal(vendorUpdate(), undefined);
  }

  reset();
  assert.equal((await send("POST", { name: "x".repeat(201) })).statusCode, 400);
  assert.equal(state.calls.some(({ sql }) => sql.startsWith("INSERT")), false);
});

test("an edit is checked only on the fields it sends, and a blank lead time is cleared, not zero", async () => {
  reset();
  assert.equal((await send("PUT", { id: 3, phone: "+233 24 111 1111" })).statusCode, 200);

  reset();
  assert.equal((await send("PUT", { id: 3, leadTimeDays: "" })).statusCode, 200);
  assert.deepEqual(vendorUpdate().values, [null, 3, 7]);

  reset();
  assert.equal((await send("PUT", { id: 3, leadTimeDays: "14" })).statusCode, 200);
  assert.deepEqual(vendorUpdate().values, [14, 3, 7]);
});

const listSql = () => state.calls.find(({ sql }) => sql.startsWith("SELECT v.id, v.name, v.\"contactName\""))?.sql;

test("the supplier list shows active suppliers unless asked for archived or all (SU-04)", async () => {
  reset();
  await handler({ httpMethod: "GET" });
  assert.match(listSql(), /v\."archivedAt" IS NULL/);

  reset();
  await handler({ httpMethod: "GET", queryStringParameters: { status: "archived" } });
  assert.match(listSql(), /v\."archivedAt" IS NOT NULL/);

  reset();
  await handler({ httpMethod: "GET", queryStringParameters: { status: "all" } });
  assert.doesNotMatch(listSql(), /archivedAt" IS/);

  reset();
  assert.equal((await handler({ httpMethod: "GET", queryStringParameters: { status: "deleted" } })).statusCode, 400);
});

test("archive and reactivate are audited in one transaction (SU-04)", async () => {
  reset({ updatedRow: { ...vendorRow, archivedAt: "2026-12-30T10:00:00.000Z" } });
  const archived = await send("PATCH", { action: "archive", id: 3 });
  assert.equal(archived.statusCode, 200);
  assert.deepEqual(sqlTrail(), ["BEGIN", 'UPDATE "vendor" SET', "AUDIT VENDOR_ARCHIVED", "COMMIT"]);
  const update = vendorUpdate();
  assert.match(update.sql, /SET "archivedAt" = NOW\(\), "archivedByUserId" = \$3/);
  assert.match(update.sql, /"archivedAt" IS NULL/);
  assert.deepEqual(update.values, [3, 7, 9]);

  reset();
  assert.equal((await send("PATCH", { action: "reactivate", id: 3 })).statusCode, 200);
  assert.equal(audits()[0].values.action, "VENDOR_REACTIVATED");
  assert.match(vendorUpdate().sql, /SET "archivedAt" = NULL, "archivedByUserId" = NULL/);

  reset({ updateRowCount: 0, updatedRow: null });
  assert.equal((await send("PATCH", { action: "archive", id: 3 })).statusCode, 409, "already archived");
  assert.equal(audits().length, 0);

  reset({ updateRowCount: 0, updatedRow: null, exists: false });
  assert.equal((await send("PATCH", { action: "archive", id: 3 })).statusCode, 404);
});

test("an archived supplier cannot be edited until it is reactivated (SU-04)", async () => {
  reset({ current: { ...vendorRow, archivedAt: "2026-11-01T10:00:00.000Z" } });
  const response = await send("PUT", { id: 3, phone: "+233 24 111 1111" });
  assert.equal(response.statusCode, 409);
  assert.equal(JSON.parse(response.body).code, "VENDOR_ARCHIVED");
  assert.equal(vendorUpdate(), undefined);
});

test("a likely duplicate supplier is flagged unless the user confirms (SU-04)", async () => {
  const duplicates = [{ id: 8, name: "Accra Party Supplies Ltd", archivedAt: "2026-10-01T10:00:00.000Z" }];
  reset({ duplicates });
  const warned = await send("POST", { name: "Accra party supplies", phone: "020 000 0000" });
  assert.equal(warned.statusCode, 409);
  const body = JSON.parse(warned.body);
  assert.equal(body.code, "VENDOR_DUPLICATE_WARNING");
  assert.deepEqual(body.candidates, [{ id: 8, name: "Accra Party Supplies Ltd", archived: true }]);
  assert.equal(state.calls.some(({ sql }) => sql.startsWith("INSERT")), false);
  const lookup = state.calls.find(({ sql }) => sql.startsWith('SELECT id, name, "archivedAt"'));
  assert.deepEqual(lookup.values, [7, 0, "accrapartysupplies", null, "200000000"]);

  reset({ duplicates });
  assert.equal((await send("POST", { name: "Accra party supplies", confirmPossibleDuplicate: true })).statusCode, 200);

  reset({ duplicates });
  assert.equal((await send("PUT", { id: 3, name: "Accra Party Supplies Ltd" })).statusCode, 409);
  assert.equal(vendorUpdate(), undefined);

  reset({ duplicates });
  assert.equal((await send("PUT", { id: 3, notes: "No identity change" })).statusCode, 200, "only name, email or phone edits are checked");
});

test("auto-link only uses active suppliers (SU-04)", async () => {
  reset();
  await send("PATCH", { action: "autolink-preview" });
  const vendorQuery = state.calls.find(({ sql }) => sql.startsWith("SELECT v.id, v.name, COALESCE"));
  assert.match(vendorQuery.sql, /v\."archivedAt" IS NULL/);
});

test("the supplier list never carries bank or Mobile Money details (SU-09)", async () => {
  reset();
  const response = await send("GET");
  const sql = listSql();
  // Only the yes/no check reads them; no payment column is selected.
  assert.doesNotMatch(sql, /, v\."(bankAccount|mobileMoneyNumber|bankName)"/);
  assert.match(sql, /AS "hasPaymentDetails"/);
  const body = response.body;
  for (const value of ["0000000000", "0200000000"]) assert.equal(body.includes(value), false);
});

test("a supplier's detail masks payment details and lists its products (SU-09, SU-08)", async () => {
  reset();
  const response = await handler({ httpMethod: "GET", queryStringParameters: { id: "3" } });
  assert.equal(response.statusCode, 200);
  const vendor = JSON.parse(response.body);
  assert.equal(vendor.bankAccount, "\u2022\u2022\u2022\u2022 0000");
  assert.equal(vendor.mobileMoneyNumber, "\u2022\u2022\u2022\u2022 0000");
  assert.equal(vendor.hasPaymentDetails, true);
  assert.deepEqual(vendor.linkedProducts.map((product) => product.name), ["Gold foil balloon"]);
  const productQuery = state.calls.find(({ sql }) => /FROM "productVendorLink" l JOIN/.test(sql));
  assert.deepEqual(productQuery.values, [7, 3]);
  assert.match(productQuery.sql, /"isDeleted", false\) = false/);

  reset();
  assert.equal((await handler({ httpMethod: "GET", queryStringParameters: { id: "abc" } })).statusCode, 400);
});

test("revealing payment details is audited first, without the values (SU-09)", async () => {
  reset();
  const response = await send("PATCH", { action: "reveal-payment", id: 3 });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(JSON.parse(response.body), {
    id: 3, bankName: "Bank", bankAccount: "0012345678", mobileMoneyNumber: "0241234567",
  });
  assert.deepEqual(sqlTrail(), ["BEGIN", "SELECT id, name,", "AUDIT VENDOR_PAYMENT_VIEWED", "COMMIT"]);
  const audit = JSON.stringify(audits()[0].values);
  assert.equal(audit.includes("0012345678") || audit.includes("0241234567"), false);

  reset({ auditFails: true });
  const failed = await send("PATCH", { action: "reveal-payment", id: 3 });
  assert.equal(failed.statusCode, 500);
  assert.equal(failed.body.includes("0012345678"), false);
});

test("without vendors:write, a reveal reads nothing and returns no values (SU-09, D3)", async () => {
  reset({ denied: true });
  const response = await send("PATCH", { action: "reveal-payment", id: 3 });
  assert.equal(state.permission, "vendors:write");
  assert.equal(response.statusCode, 403);
  assert.equal(state.calls.length, 0, "no query and no audit entry");
  assert.equal(response.body.includes("0012345678"), false);
});

test("edits answer with masked payment details and refuse a masked value (SU-09)", async () => {
  reset({ updatedRow: { ...vendorRow, phone: "+233 24 111 1111" } });
  const saved = JSON.parse((await send("PUT", { id: 3, phone: "+233 24 111 1111" })).body);
  assert.equal(saved.bankAccount, "\u2022\u2022\u2022\u2022 0000");

  reset();
  const masked = await send("PUT", { id: 3, bankAccount: "\u2022\u2022\u2022\u2022 0000" });
  assert.equal(masked.statusCode, 400);
  assert.equal(vendorUpdate(), undefined);
});

