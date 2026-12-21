import assert from "node:assert/strict";
import test from "node:test";
import { buildInvoiceUpdateAuditEvent, describeInvoiceChanges } from "./invoiceAudit.js";

const before = {
  id: 9, organizationId: 7, invoiceNumber: "INV-9", status: "SENT", currency: "GHS",
  issueDate: new Date("2026-12-01T00:00:00Z"), dueDate: new Date("2026-12-15T00:00:00Z"), paidAt: null,
  subtotal: "100.00", taxRate: "0.00", taxAmount: "0.00", discount: "0.00", total: "100.00",
  clientName: "Ama Mensah", clientEmail: "ama@example.invalid", clientAddress: "Accra", notes: "Private note",
  lineItems: [{ description: "Design", quantity: "1.00", unitPrice: "100.00" }],
};
const actor = { userId: 3, fullName: "Staff Member" };

test("unchanged saves from the full edit form produce no audit event", () => {
  const resaved = { ...before, subtotal: 100, total: 100, issueDate: new Date("2026-12-01T00:00:00Z"), lineItems: [{ description: "Design", quantity: 1, unitPrice: 100 }] };
  assert.equal(describeInvoiceChanges(before, resaved).changed, false);
  assert.equal(buildInvoiceUpdateAuditEvent({ before, after: resaved, actor }), null);
});

test("financial changes record before and after values; client details record only that they changed", () => {
  const after = {
    ...before, total: "120.00", subtotal: "120.00", dueDate: new Date("2026-12-31T00:00:00Z"),
    clientEmail: "new@example.invalid", notes: "Another private note",
    lineItems: [{ description: "Design", quantity: "1.00", unitPrice: "100.00" }, { description: "Hosting", quantity: "1.00", unitPrice: "20.00" }],
  };
  const event = buildInvoiceUpdateAuditEvent({ before, after, actor, requestId: "req-1", ipAddress: "127.0.0.1" });
  assert.equal(event.action, "INVOICE_UPDATED");
  assert.equal(event.severity, "warning");
  assert.equal(event.organizationId, 7);
  assert.equal(event.userId, 3);
  assert.deepEqual(event.metadata.changes.total, { from: "100.00", to: "120.00" });
  assert.deepEqual(event.metadata.changes.dueDate, { from: "2026-12-15", to: "2026-12-31" });
  assert.deepEqual(event.metadata.changes.lineItems, { fromCount: 1, toCount: 2 });
  assert.deepEqual(event.metadata.privateFieldsChanged, ["clientEmail", "notes"]);
  const serialized = JSON.stringify(event);
  for (const value of ["ama@example.invalid", "new@example.invalid", "Private note", "Ama Mensah", "Hosting"]) {
    assert.equal(serialized.includes(value), false, `${value} must not be logged`);
  }
});

test("status changes and voids are labelled and voids are warnings", () => {
  const accepted = buildInvoiceUpdateAuditEvent({ before, after: { ...before, status: "ACCEPTED" }, actor });
  assert.equal(accepted.action, "INVOICE_STATUS_CHANGED");
  assert.equal(accepted.severity, "info");
  assert.match(accepted.summary, /from SENT to ACCEPTED/);
  const voided = buildInvoiceUpdateAuditEvent({ before, after: { ...before, status: "VOID" }, actor });
  assert.equal(voided.severity, "warning");
  assert.deepEqual(voided.metadata.changes, { status: { from: "SENT", to: "VOID" } });
});
