import { expect, test } from "@playwright/test";

test.describe.configure({ timeout: 60_000 });
const admin = { id: 1, userId: 1, organizationId: 1, fullName: "Admin User", email: "admin@example.com", roleName: "Admin", role: { name: "Admin", permissions: null } };
const invoice = {
  id: 41, organizationId: 1, organization: { id: 1, name: "Faako", slug: "faako" }, invoiceNumber: "INV-202612-001-0007", status: "SENT", currency: "GHS",
  issueDate: "2026-12-01T00:00:00.000Z", dueDate: "2026-12-31T00:00:00.000Z", clientName: "Sanitized Client", clientEmail: "client@example.invalid",
  subtotal: 100, taxRate: 0, taxAmount: 0, discount: 0, total: 100, paidAmount: 0, creditedAmount: 0, balanceDue: 100, paymentStatus: "unpaid",
  lineItems: [{ id: 1, description: "Work", quantity: 1, unitPrice: 100, amount: 100, sortOrder: 0 }],
};

async function open(page, status) {
  const posts = [];
  await page.addInitScript(user => localStorage.setItem("user", JSON.stringify(user)), admin);
  await page.route("**/api/**", async route => {
    const req = route.request();
    const { pathname } = new URL(req.url());
    if (!pathname.startsWith("/api/")) return route.continue();
    const reply = body => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    if (pathname === "/api/auth/session") return reply({ user: admin, csrfToken: "csrf-token" });
    if (pathname === "/api/organizations") return reply([{ id: 1, name: "Faako", slug: "faako" }]);
    if (pathname === "/api/invoices") return reply({ invoices: [{ ...invoice, status }] });
    if (pathname.startsWith("/api/invoices/41/") && req.method() === "POST") {
      posts.push(pathname);
      return reply({ ...invoice, status, deliveryRecipient: "client@example.invalid" });
    }
    return reply({ notifications: [], unreadCount: 0, enabled: false, links: [], payments: [], creditNotes: [] });
  });
  await page.goto("/invoicing?invoiceId=41", { waitUntil: "domcontentloaded" });
  return posts;
}

test("staff can email a new link for a sent invoice", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const posts = await open(page, "SENT");
  await expect(page.getByRole("button", { name: "Send invoice", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Resend link" }).click();
  await expect(page.getByText(/New link for INV-202612-001-0007 sent to client@example.invalid/).first()).toBeVisible();
  expect(posts).toEqual(["/api/invoices/41/resend-link"]);
});

test("paid invoices offer no resend", async ({ page }) => {
  await open(page, "PAID");
  await expect(page.getByRole("button", { name: "Download PDF" }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Resend link" })).toHaveCount(0);
});
