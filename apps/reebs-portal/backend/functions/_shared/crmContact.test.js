import assert from "node:assert/strict";
import test from "node:test";
import { createCrmContactRequest, upsertCrmCustomerFromContact } from "./crmContact.js";

const enquiry = {
  name: "Ama Mensah",
  email: "ama@example.com",
  phone: "024 000 0000",
  topic: "Bouncy castle",
  message: "Do you have a castle free on Saturday?",
};

// A fake client that answers the duplicate lookup with `existing` and records every query.
const createClient = ({ existing = null } = {}) => {
  const calls = [];
  let nextId = 900;
  return {
    calls,
    query: async (sql, values = []) => {
      calls.push({ sql, values });
      if (/"matchReason"/.test(sql)) return { rows: existing ? [existing] : [] };
      if (/INSERT INTO "customer"/.test(sql)) return { rows: [{ id: 501 }] };
      if (/FROM "customer" c\s+WHERE c\.id = \$1/.test(sql)) {
        return { rows: [{ id: values[0], reference: "CUS-000501", customerType: "individual", name: enquiry.name }] };
      }
      if (/UPDATE "customer" SET "segmentOverride"/.test(sql)) {
        return { rows: [{ id: values[1], reference: "CUS-000501", segmentOverride: values[0] }] };
      }
      if (/INSERT INTO "contactRequest"/.test(sql)) return { rows: [{ id: nextId++, customerId: values[1] }] };
      if (/INSERT INTO "customerActivity"/.test(sql)) return { rows: [{ id: nextId++ }] };
      return { rows: [], rowCount: 0 };
    },
  };
};

const archivedCustomer = {
  id: 42,
  reference: "CUS-000042",
  customerType: "individual",
  name: "Ama Mensah",
  email: "ama@example.com",
  deletedAt: new Date("2026-11-01T10:00:00Z"),
  matchReason: "exact_email",
};

test("a website enquiry does not reactivate an archived customer (D1)", async () => {
  const client = createClient({ existing: archivedCustomer });
  const customer = await upsertCrmCustomerFromContact(client, 1, enquiry);

  assert.equal(customer.id, 42);
  assert.ok(customer.deletedAt, "the customer stays archived");
  assert.equal(
    client.calls.some(({ sql }) => /UPDATE "customer"/.test(sql)),
    false,
    "no customer row is updated"
  );
});

test("an enquiry from an archived customer is linked and flagged for staff", async () => {
  const client = createClient({ existing: archivedCustomer });
  const result = await createCrmContactRequest(client, 1, { ...enquiry, metadata: { page: "contact" } });

  assert.equal(result.customer.id, 42);
  const insert = client.calls.find(({ sql }) => /INSERT INTO "contactRequest"/.test(sql));
  assert.equal(insert.values[1], 42, "the request is linked to the archived customer");
  assert.deepEqual(JSON.parse(insert.values.at(-1)), { page: "contact", customerArchived: true });
  assert.equal(client.calls.at(-1).sql, "COMMIT");
});

test("an enquiry from an active customer is linked without changes", async () => {
  const client = createClient({ existing: { ...archivedCustomer, deletedAt: null } });
  const result = await createCrmContactRequest(client, 1, enquiry);

  assert.equal(result.customer.id, 42);
  const insert = client.calls.find(({ sql }) => /INSERT INTO "contactRequest"/.test(sql));
  assert.deepEqual(JSON.parse(insert.values.at(-1)), { customerArchived: false });
  assert.equal(client.calls.some(({ sql }) => /UPDATE "customer"/.test(sql)), false);
});

test("a customer created from a website enquiry gets an audit entry in the same transaction (CS-03)", async () => {
  const client = createClient();
  await createCrmContactRequest(client, 1, enquiry, {
    source: "website",
    actorLabel: "Website enquiry",
    requestId: "req-123",
    ipAddress: "203.0.113.9",
  });

  const sqls = client.calls.map(({ sql }) => sql);
  const createIndex = sqls.findIndex((sql) => /INSERT INTO "customer"/.test(sql));
  const auditIndex = sqls.findIndex((sql) => /INSERT INTO "auditLog"/.test(sql));
  assert.ok(createIndex > 0 && auditIndex > createIndex, "audit is written after the insert");
  assert.equal(sqls[0], "BEGIN");
  assert.equal(sqls.at(-1), "COMMIT");

  const values = client.calls[auditIndex].values;
  assert.equal(values[0], 1, "organisation");
  assert.equal(values[1], null, "no user");
  assert.equal(values[2], "CUSTOMER_CREATED");
  assert.equal(values[3], "customer");
  assert.equal(values[4], "CUS-000501");
  assert.equal(values[7], "website");
  assert.equal(values[12], "system");
  assert.equal(values[13], "Website enquiry");
  assert.equal(values[14], "req-123");
});

test("linking an existing customer writes no creation audit entry", async () => {
  const client = createClient({ existing: { ...archivedCustomer, deletedAt: null } });
  await createCrmContactRequest(client, 1, enquiry);
  assert.equal(client.calls.some(({ sql }) => /INSERT INTO "auditLog"/.test(sql)), false);
});
