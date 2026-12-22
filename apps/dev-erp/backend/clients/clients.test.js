import assert from "node:assert/strict";
import test from "node:test";
import { suggestClientMatches } from "./clientMatching.js";
import { buildClientBalances, createClientHandlers, resolveClientId } from "./clients.routes.js";

const record = (id, name, email = null) => ({ type: "invoice", id, name, email, label: `INV-${id}` });

test("records group by name, never by a shared email", () => {
  const groups = suggestClientMatches({
    clients: [{ id: 1, name: "Acme  Ltd", email: "office@acme.invalid" }],
    records: [record(1, "acme ltd", "office@acme.invalid"), record(2, "ACME Ltd "), record(3, "Beta", "office@acme.invalid"), record(4, null, "x@y.invalid")],
  });
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0].matchingClient, { id: 1, name: "Acme  Ltd" });
  assert.deepEqual(groups[0].records.map(({ id }) => id), [1, 2]);
  assert.equal(groups[1].matchingClient, null);
  assert.deepEqual(groups[1].sameEmailClients, [{ id: 1, name: "Acme  Ltd" }]);
});

test("one name with two emails is flagged for a person to decide", () => {
  const [group] = suggestClientMatches({ clients: [], records: [record(1, "Ama", "a@x.invalid"), record(2, "Ama", "b@x.invalid")] });
  assert.equal(group.needsReview, true);
  assert.deepEqual(group.emails, ["a@x.invalid", "b@x.invalid"]);
});

test("balances stay per currency, after credits, and leave out drafts and void invoices", () => {
  const invoice = (over) => ({ status: "SENT", currency: "GHS", total: 100, paidAmount: 0, creditedAmount: 0, ...over });
  assert.deepEqual(buildClientBalances([
    invoice({ total: 100.1, paidAmount: 40.05, creditedAmount: 10 }),
    invoice({ status: "PAID", paidAmount: 100 }),
    invoice({ status: "DRAFT", total: 999 }),
    invoice({ status: "VOID", total: 999 }),
    invoice({ currency: "CAD", total: 50 }),
  ]), [
    { currency: "GHS", invoiced: 190.1, paid: 140.05, outstanding: 50.05 },
    { currency: "CAD", invoiced: 50, paid: 0, outstanding: 50 },
  ]);
});

const setup = ({ clients = [], invoices = [] } = {}) => {
  const audits = [];
  const queried = [];
  const matches = (row, where) => Object.entries(where).every(([field, value]) =>
    value?.equals ? row[field]?.toLowerCase() === value.equals.toLowerCase() : value?.not !== undefined ? row[field] !== value.not : row[field] === value);
  const model = (name, rows) => ({
    findFirst: async ({ where }) => rows.find((row) => matches(row, where)) ?? null,
    findMany: async ({ where }) => { queried.push(name); return rows.filter((row) => matches(row, where)); },
    create: async ({ data }) => { const row = { id: rows.length + 1, ...data }; rows.push(row); return row; },
    update: async ({ where, data }) => Object.assign(rows.find((row) => row.id === where.id), data),
    updateMany: async ({ where, data }) => { const found = rows.filter((row) => matches(row, where)); found.forEach((row) => Object.assign(row, data)); return { count: found.length }; },
  });
  const prisma = {
    client: model("client", clients), invoice: model("invoice", invoices), project: model("project", []), proposal: model("proposal", []),
    booking: model("booking", []), devErpStandalonePaymentRequest: model("payment", []),
  };
  prisma.$transaction = (run) => run(prisma);
  const handlers = createClientHandlers({ prisma, auditAdminChange: async (_req, event) => { audits.push(event); } });
  const call = async (handler, req) => {
    let status = 200;
    let body;
    const res = { status: (code) => { status = code; return res; }, json: (value) => { body = value; } };
    await handler({ params: {}, query: {}, user: { userId: 1, organizationId: 1, roleName: "Admin", modules: [] }, ...req }, res);
    return { status, body };
  };
  return { handlers, call, audits, queried, clients, invoices, prisma };
};

test("creating a client links only unclaimed records in the same organisation", async () => {
  const invoices = [
    { id: 1, organizationId: 1, clientId: null },
    { id: 2, organizationId: 2, clientId: null },
    { id: 3, organizationId: 1, clientId: 9 },
  ];
  const { handlers, call, audits } = setup({ invoices });
  const { status, body } = await call(handlers.create, { body: { name: " Acme ", email: "office@acme.invalid", links: invoices.map(({ id }) => ({ type: "invoice", id })) } });
  assert.equal(status, 201);
  assert.equal(body.linked, 1);
  assert.deepEqual(invoices.map((invoice) => invoice.clientId), [body.client.id, null, 9]);
  assert.equal(audits[0].action, "CLIENT_CREATED");
  assert.equal(JSON.stringify(audits).includes("acme.invalid"), false);
});

test("a second client with the same name is refused", async () => {
  const { handlers, call } = setup({ clients: [{ id: 1, organizationId: 1, name: "Acme" }] });
  await assert.rejects(call(handlers.create, { body: { name: "ACME" } }), { status: 409 });
});

test("another organisation's client is not found, and cannot be picked on a form", async () => {
  const { handlers, call, prisma } = setup({ clients: [{ id: 1, organizationId: 2, name: "Other" }] });
  await assert.rejects(call(handlers.get, { params: { id: "1" } }), { status: 404 });
  await assert.rejects(resolveClientId(prisma, { organizationId: 1, value: 1 }), { status: 400 });
  assert.equal(await resolveClientId(prisma, { organizationId: 1, value: undefined }), undefined);
  assert.equal(await resolveClientId(prisma, { organizationId: 1, value: "" }), null);
});

test("a role sees only the client records its modules allow", async () => {
  const user = { userId: 2, organizationId: 1, roleName: "Assistant", modules: ["clients", "projects"] };
  const { handlers, call, queried } = setup({ clients: [{ id: 1, organizationId: 1, name: "Acme" }] });
  const { body } = await call(handlers.get, { params: { id: "1" }, user });
  assert.deepEqual(Object.keys(body.records), ["project"]);
  assert.equal(body.balances, null);
  assert.deepEqual(queried, ["project"]);
  await assert.rejects(call(handlers.link, { params: { id: "1" }, user, body: { links: [{ type: "invoice", id: 1 }] } }), { status: 400 });
});
