import assert from "node:assert/strict";
import test from "node:test";
import { InvoiceNumberConflictError, allocateInvoiceNumber, invoiceNumberPrefix, isInvoiceNumberConflict, withInvoiceNumber } from "./invoiceNumbering.js";

const date = new Date("2026-12-31T23:30:00Z");
const fakeTx = (numbers, invoicePrefix = null) => {
  const calls = [];
  return {
    calls,
    organisationProfile: { findUnique: async () => ({ invoicePrefix }) },
    $queryRawUnsafe: async (sql, ...args) => { calls.push({ sql, args }); return []; },
    invoice: { findMany: async ({ where }) => {
      calls.push({ where });
      return numbers.filter(number => number.startsWith(where.invoiceNumber.startsWith)).map(invoiceNumber => ({ invoiceNumber }));
    } },
  };
};

test("the prefix uses the UTC month and a padded organization id", () => {
  assert.equal(invoiceNumberPrefix(7, date), "INV-202612-007");
  assert.equal(invoiceNumberPrefix(1234, new Date("2027-01-01T00:00:00Z")), "INV-202701-1234");
});

test("allocation locks the organization and continues after the highest sequence, so deletion gaps never cause reuse", async () => {
  const tx = fakeTx(["INV-202612-007-0001", "INV-202612-007-0003", "INV-202612-007-MANUAL", "INV-202611-007-0099", "INV-202612-007-0002-A"]);
  assert.equal(await allocateInvoiceNumber(tx, 7, date), "INV-202612-007-0004");
  assert.match(tx.calls[0].sql, /FROM "Organization" WHERE "id" = \$1 FOR UPDATE/);
  assert.deepEqual(tx.calls[0].args, [7]);
  assert.deepEqual(tx.calls[1].where, { organizationId: 7, invoiceNumber: { startsWith: "INV-202612-007-" } });
  assert.equal(await allocateInvoiceNumber(fakeTx([]), 7, date), "INV-202612-007-0001");
  assert.equal(await allocateInvoiceNumber(fakeTx(["INV-202612-007-0009", "BN-202612-007-0002"], "BN"), 7, date), "BN-202612-007-0003");
  assert.equal(await allocateInvoiceNumber(fakeTx(["INV-202612-007-9999"]), 7, date), "INV-202612-007-10000");
});

test("only unique violations on the invoice number count as numbering conflicts", () => {
  assert.equal(isInvoiceNumberConflict({ code: "P2002", meta: { target: ["organizationId", "invoiceNumber"] } }), true);
  assert.equal(isInvoiceNumberConflict({ code: "P2002", meta: { driverAdapterError: { cause: { constraint: { fields: ["organizationId", "invoiceNumber"] } } } } }), true);
  assert.equal(isInvoiceNumberConflict({ code: "P2002", meta: { target: ["generationKey"] } }), false);
  assert.equal(isInvoiceNumberConflict({ code: "P2025" }), false);
});

test("allocated numbers are retried after a collision; a chosen number that exists is a 409", async () => {
  const conflict = Object.assign(new Error("Unique constraint failed"), { code: "P2002", meta: { target: ["organizationId", "invoiceNumber"] } });
  let attempts = 0;
  const flaky = { $transaction: async (fn) => fn({
    ...fakeTx([]),
    $queryRawUnsafe: async () => [],
  }) };
  const created = await withInvoiceNumber(flaky, { organizationId: 7, date }, async (_tx, number) => {
    attempts += 1;
    if (attempts < 3) throw conflict;
    return number;
  });
  assert.equal(created, "INV-202612-007-0001");
  assert.equal(attempts, 3);

  await assert.rejects(withInvoiceNumber(flaky, { organizationId: 7, requested: "CUSTOM-1" }, async () => { throw conflict; }),
    error => error instanceof InvoiceNumberConflictError && error.status === 409);
  await assert.rejects(withInvoiceNumber(flaky, { organizationId: 7, date }, async () => { throw conflict; }), /Unable to allocate/);
  const other = Object.assign(new Error("other"), { code: "P2002", meta: { target: ["generationKey"] } });
  await assert.rejects(withInvoiceNumber(flaky, { organizationId: 7, date }, async () => { throw other; }), error => error === other);
  assert.equal(await withInvoiceNumber(flaky, { organizationId: 7, requested: "CUSTOM-2" }, async (_tx, number) => number), "CUSTOM-2");
});
