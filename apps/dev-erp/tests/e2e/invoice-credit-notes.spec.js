import { expect, test } from "@playwright/test";

test.describe.configure({ timeout: 60_000 });

const admin = { id: 1, userId: 1, organizationId: 1, fullName: "Admin User", email: "admin@example.com", roleName: "Admin", role: { name: "Admin", permissions: null } };
const baseInvoice = {
  id: 41, organizationId: 1, organization: { id: 1, name: "Faako", slug: "faako" }, invoiceNumber: "INV-202612-001-0007",
  status: "SENT", currency: "GHS", issueDate: "2026-12-01T00:00:00.000Z", dueDate: "2026-12-31T00:00:00.000Z", paidAt: null,
  clientName: "Sanitized Client", clientEmail: "client@example.invalid", clientAddress: null, notes: null,
  subtotal: 1500, taxRate: 0, taxAmount: 0, discount: 0, total: 1500,
  paidAmount: 1000, creditedAmount: 0, netTotal: 1500, balanceDue: 500, paymentStatus: "part_paid",
  lineItems: [{ id: 1, description: "Website build", quantity: 1, unitPrice: 1500, amount: 1500, sortOrder: 0 }],
};

test("staff issue a credit note against the unpaid balance after confirming", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript((user) => localStorage.setItem("user", JSON.stringify(user)), admin);
  let invoice = { ...baseInvoice };
  const notes = [];
  const writes = [];
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const { pathname } = new URL(req.url());
    if (!pathname.startsWith("/api/")) return route.continue();
    const reply = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (pathname === "/api/auth/session") return reply({ user: admin, csrfToken: "csrf-token" });
    if (pathname === "/api/organizations") return reply([{ id: 1, name: "Faako", slug: "faako" }]);
    if (pathname === "/api/invoices") return reply({ invoices: [invoice] });
    if (pathname === "/api/invoices/41/payments") return reply({ payments: [] });
    if (pathname === "/api/invoices/41/paystack-links") return reply({ enabled: false, links: [] });
    if (pathname === "/api/invoices/41/credit-notes") {
      if (req.method() === "GET") return reply({ creditNotes: notes });
      writes.push({ body: req.postDataJSON(), key: req.headers()["idempotency-key"] });
      const note = { id: 1, invoiceId: 41, creditNoteNumber: "CN-202612-001-0001", amount: 300, currency: "GHS", reason: req.postDataJSON().reason, issuedAt: "2026-12-20T10:00:00.000Z", issuedBy: { id: 1, fullName: "Admin User" } };
      notes.push(note);
      invoice = { ...invoice, creditedAmount: 300, netTotal: 1200, balanceDue: 200 };
      return reply({ creditNote: note, invoice }, 201);
    }
    return reply({ notifications: [], unreadCount: 0 });
  });

  await page.goto("/invoicing?invoiceId=41", { waitUntil: "domcontentloaded" });
  const card = page.getByRole("region", { name: "Credit notes" });
  await card.getByRole("button", { name: "Issue credit note" }).click();
  await card.getByLabel("Amount (GHS)").fill("300");
  await card.getByLabel("Reason").fill("Proposal amended to 1,200");

  const dialog = page.getByRole("alertdialog", { name: "Issue credit note?" });
  await card.getByRole("button", { name: "Issue credit note" }).last().click();
  await expect(dialog).toContainText("cannot be edited or removed");
  await expect(dialog.getByRole("button", { name: "Go back" })).toBeFocused();
  await dialog.getByRole("button", { name: "Go back" }).click();
  await expect(dialog).toHaveCount(0);
  expect(writes).toHaveLength(0);

  await card.getByRole("button", { name: "Issue credit note" }).last().click();
  await dialog.getByRole("button", { name: "Issue credit note" }).click();
  await expect(card.getByText("CN-202612-001-0001")).toBeVisible();
  await expect(card.getByText("Proposal amended to 1,200")).toBeVisible();
  await expect(page.locator(".invoice-preview-stat").filter({ hasText: "Credited" })).toBeVisible();
  await expect(page.locator(".invoice-preview-stat").filter({ hasText: "Balance due" })).toContainText("200");
  expect(writes).toHaveLength(1);
  expect(writes[0].body).toEqual({ amount: "300", reason: "Proposal amended to 1,200" });
  expect(writes[0].key?.length).toBeGreaterThanOrEqual(8);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("paid invoices without credit notes show no credit note card", async ({ page }) => {
  await page.addInitScript((user) => localStorage.setItem("user", JSON.stringify(user)), admin);
  const invoice = { ...baseInvoice, status: "PAID", paidAmount: 1500, balanceDue: 0, paymentStatus: "paid" };
  await page.route("**/api/**", async (route) => {
    const { pathname } = new URL(route.request().url());
    if (!pathname.startsWith("/api/")) return route.continue();
    const reply = (body) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    if (pathname === "/api/auth/session") return reply({ user: admin, csrfToken: "csrf-token" });
    if (pathname === "/api/organizations") return reply([{ id: 1, name: "Faako", slug: "faako" }]);
    if (pathname === "/api/invoices") return reply({ invoices: [invoice] });
    if (pathname === "/api/invoices/41/payments") return reply({ payments: [] });
    if (pathname === "/api/invoices/41/credit-notes") return reply({ creditNotes: [] });
    return reply({ notifications: [], unreadCount: 0, enabled: false, links: [] });
  });
  await page.goto("/invoicing?invoiceId=41", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("INV-202612-001-0007").first()).toBeVisible();
  await expect(page.getByRole("region", { name: "Credit notes" })).toHaveCount(0);
});
