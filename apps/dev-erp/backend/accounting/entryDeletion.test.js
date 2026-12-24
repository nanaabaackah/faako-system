import assert from "node:assert/strict";
import test from "node:test";
import { getEntryDeletionBlocker } from "./entryDeletion.js";

const entry = { source: "MANUAL", status: "PENDING", paidAt: null, invoiceNumber: null };

test("an unpaid manual entry can be deleted", () => {
  assert.equal(getEntryDeletionBlocker(entry), null);
});

test("paid, previously paid and invoiced entries must be archived", () => {
  for (const change of [{ status: "PAID" }, { paidAt: new Date() }, { invoiceNumber: "INV-202612-001-0001" }]) {
    const blocker = getEntryDeletionBlocker({ ...entry, ...change });
    assert.equal(blocker.status, 409);
    assert.match(blocker.error, /archive/i);
  }
});

test("system entries are never deleted here", () => {
  assert.equal(getEntryDeletionBlocker({ ...entry, source: "INVOICE" }).status, 400);
});
