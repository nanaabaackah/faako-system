import assert from "node:assert/strict";
import test from "node:test";
import { buildInvoiceEmailContent } from "../invoiceEmailTemplate.js";
import { createInvoiceLinkResendHandler, invoiceLinkExpiry } from "./invoiceLink.js";

const NOW = new Date("2026-12-21T12:00:00Z");
const base = {
  id: 5, organizationId: 7, invoiceNumber: "INV-5", status: "SENT", archivedAt: null, dueDate: new Date("2026-12-31T00:00:00Z"),
  clientEmail: "client@example.invalid", viewToken: "old", viewTokenExpiresAt: new Date("2026-12-20T00:00:00Z"), viewTokenIssuedByUserId: null,
};

test("links last through the 30th day after the due date, or 30 days from now if that is later", () => {
  assert.equal(invoiceLinkExpiry(new Date("2026-12-31T00:00:00Z"), NOW).toISOString(), "2027-01-31T00:00:00.000Z");
  assert.equal(invoiceLinkExpiry(null, NOW).toISOString(), "2027-01-20T12:00:00.000Z");
  assert.equal(invoiceLinkExpiry(new Date("2026-10-01T00:00:00Z"), NOW).toISOString(), "2027-01-20T12:00:00.000Z");
});

const setup = ({ invoice = base, user = { userId: 3, organizationId: 7 }, global = false, viewUrl = (token) => `https://erp.example/invoice/view/${token}`, deliver } = {}) => {
  const state = { invoice: { ...invoice }, sent: [], audits: [], tokens: 0 };
  const handler = createInvoiceLinkResendHandler({
    prisma: { invoice: {
      findFirst: async ({ where }) => (where.id === state.invoice.id && (where.organizationId ?? 7) === state.invoice.organizationId ? { ...state.invoice } : null),
      findUnique: async () => ({ ...state.invoice }),
      updateMany: async ({ where, data }) => {
        if (where.viewToken !== state.invoice.viewToken || (where.status && !where.status.in.includes(state.invoice.status))) return { count: 0 };
        Object.assign(state.invoice, data);
        return { count: 1 };
      },
    } },
    isGlobalAdmin: () => global, parseInvoiceId: Number, generateToken: () => `new-${++state.tokens}`, buildViewUrl: viewUrl,
    deliverInvoice: async (_invoice, url) => { if (deliver) await deliver(); state.sent.push(url); return { deliveryRecipient: "client@example.invalid" }; },
    serializeInvoice: ({ id, status }) => ({ id, status }), writeAuditLog: async (_p, event) => { state.audits.push(event); }, environment: "test", now: () => NOW,
  });
  const call = async () => {
    const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
    await handler({ params: { id: "5" }, headers: {}, user }, res);
    return res;
  };
  return { state, call };
};

test("resending emails a new link, replaces the old one and is audited without the token or email", async () => {
  const { state, call } = setup();
  const res = await call();
  assert.equal(res.statusCode, 200);
  assert.deepEqual(state.sent, ["https://erp.example/invoice/view/new-1"]);
  assert.deepEqual([state.invoice.viewToken, state.invoice.viewTokenExpiresAt.toISOString(), state.invoice.viewTokenIssuedByUserId, state.invoice.status], ["new-1", "2027-01-31T00:00:00.000Z", 3, "SENT"]);
  assert.equal(state.audits[0].action, "INVOICE_LINK_RESENT");
  assert.equal(/new-1|client@/.test(JSON.stringify(state.audits)), false);
});

test("a double click sends one email, and its link is the one that works", async () => {
  const { state, call } = setup();
  const results = await Promise.all([call(), call()]);
  assert.deepEqual(results.map((res) => res.statusCode).sort(), [200, 409]);
  assert.deepEqual(state.sent, [`https://erp.example/invoice/view/${state.invoice.viewToken}`]);
});

test("a failed email restores the previous link", async () => {
  const { state, call } = setup({ deliver: () => { throw Object.assign(new Error("Mail is down"), { status: 502 }); } });
  const res = await call();
  assert.equal(res.statusCode, 502);
  assert.deepEqual([state.invoice.viewToken, state.invoice.viewTokenExpiresAt], ["old", base.viewTokenExpiresAt]);
  assert.equal(state.audits.length, 0);
});

test("other organizations, inactive invoices and missing link configuration are refused", async () => {
  assert.equal((await setup({ user: { userId: 9, organizationId: 8 } }).call()).statusCode, 404);
  for (const status of ["DRAFT", "QUOTATION", "PAID", "VOID", "DECLINED"]) {
    const { state, call } = setup({ invoice: { ...base, status } });
    assert.equal((await call()).statusCode, 409, status);
    assert.equal(state.sent.length, 0);
  }
  const unconfigured = setup({ viewUrl: () => null });
  assert.equal((await unconfigured.call()).statusCode, 503);
  assert.equal(unconfigured.state.invoice.viewToken, "old");
});

test("the invoice email shows a credit only when there is one", () => {
  const invoice = { invoiceNumber: "INV-5", currency: "GHS", subtotal: 1500, total: 1500, paidAmount: 1000, creditedAmount: 300, lineItems: [] };
  const credited = buildInvoiceEmailContent(invoice, {});
  assert.match(credited.text, /Credit: -.*300/);
  assert.match(credited.html, />Credit<\/td>/);
  assert.match(credited.text, /Balance due: .*200/);
  const plain = buildInvoiceEmailContent({ ...invoice, creditedAmount: 0 }, {});
  assert.doesNotMatch(plain.text + plain.html, /Credit: -|>Credit</);
});
