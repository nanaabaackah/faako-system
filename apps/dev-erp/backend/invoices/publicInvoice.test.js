import assert from "node:assert/strict";
import test from "node:test";
import { serializePublicInvoice } from "./publicInvoice.js";

const invoice = {
  id: 5, organizationId: 7, invoiceNumber: "INV-5", status: "SENT", currency: "GHS", issueDate: null, dueDate: null,
  clientName: "Client", clientEmail: "client@example.invalid", viewToken: "secret-token",
  subtotal: "1500.00", taxRate: "0.00", taxAmount: "0.00", discount: "0.00", total: "1500.00", paidAmount: "1000.00", creditedAmount: "300.00",
  organization: { id: 7, name: "By Nana", slug: "by-nana" }, lineItems: [],
};

test("a client is asked for the balance after credit notes", () => {
  const result = serializePublicInvoice(invoice);
  assert.equal(result.creditedAmount, 300);
  assert.equal(result.netTotal, 1200);
  assert.equal(result.balanceDue, 200);
  assert.equal(serializePublicInvoice({ ...invoice, creditedAmount: undefined }).balanceDue, 500);
});

test("the public response omits the link token, client email and tenant id", () => {
  const text = JSON.stringify(serializePublicInvoice(invoice));
  for (const hidden of ["secret-token", "client@example.invalid", "organizationId", "by-nana"]) assert.equal(text.includes(hidden), false, hidden);
});
