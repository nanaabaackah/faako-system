import { expect, test } from "@playwright/test";

test.describe.configure({ timeout: 60_000 });
const admin = { id: 1, userId: 1, organizationId: 1, fullName: "Admin User", email: "admin@example.com", roleName: "Admin", role: { name: "Admin", permissions: null } };
const org = { id: 1, name: "Faako", slug: "faako" };
const invoice = (id, overrides = {}) => ({
  id, organizationId: 1, organization: org, invoiceNumber: `INV-202612-001-000${id}`, status: "SENT", currency: "GHS",
  issueDate: "2026-12-01T00:00:00.000Z", dueDate: "2026-12-31T00:00:00.000Z", clientName: "A Client With A Fairly Long Business Name Limited",
  clientEmail: "accounts.payable.department@example.invalid", subtotal: 1500, taxRate: 0, taxAmount: 0, discount: 0, total: 1500,
  paidAmount: 1000, creditedAmount: 0, balanceDue: 500, paymentStatus: "part_paid",
  lineItems: [{ id, description: "Website design and build with content support", quantity: 1, unitPrice: 1500, amount: 1500, sortOrder: 0 }], ...overrides,
});
const entry = (id) => ({ id, organization: org, type: "EXPENSE", status: "PENDING", currency: "GHS", amount: 250, serviceName: `Hosting ${id}`, detail: "Monthly hosting for the client platform", source: "MANUAL", dueAt: "2026-12-28T00:00:00.000Z", createdAt: "2026-12-01T00:00:00.000Z" });

async function mockFinance(page) {
  const writes = [];
  const archived = new Set();
  let invoices = [invoice(1), invoice(2, { status: "OVERDUE" }), invoice(3, { status: "DRAFT", paidAmount: 0, balanceDue: 1500, paymentStatus: "unpaid" })];
  await page.addInitScript((user) => localStorage.setItem("user", JSON.stringify(user)), admin);
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const { pathname } = new URL(req.url());
    if (!pathname.startsWith("/api/")) return route.continue();
    const reply = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (pathname === "/api/auth/session") return reply({ user: admin, csrfToken: "csrf-token" });
    if (pathname === "/api/organizations") return reply([org]);
    if (pathname === "/api/invoices") return reply({ invoices: invoices.filter((row) => !archived.has(`invoices/${row.id}`)) });
    if (pathname === "/api/accounting/entries") return reply({ entries: [1, 2, 3].map(entry).filter((row) => !archived.has(`entries/${row.id}`)), faakoStatus: "ok" });
    if (req.method() !== "GET") {
      writes.push([req.method(), pathname, req.postDataJSON()]);
      const match = pathname.match(/(invoices|entries)\/(\d+)(\/archive)?$/);
      if (match?.[3]) {
        if (match[2] === "2") return reply({ error: "A payment link is still open." }, 409);
        archived.add(`${match[1]}/${match[2]}`);
        return reply({});
      }
      if (req.method() === "PATCH") {
        invoices = invoices.map((row) => (row.id === Number(match[2]) ? { ...row, ...req.postDataJSON() } : row));
        return reply(invoices.find((row) => row.id === Number(match[2])));
      }
    }
    return reply({ notifications: [], unreadCount: 0, enabled: false, links: [], payments: [], creditNotes: [] });
  });
  return writes;
}

const expectNoSidewaysScroll = async (page) => {
  const { scroll, client } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(scroll).toBeLessThanOrEqual(client);
};
const expectOnScreen = async (page, locator) => {
  const box = await locator.boundingBox();
  const { width, height } = page.viewportSize();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
  expect(box.y + box.height).toBeLessThanOrEqual(height);
};

for (const [width, height] of [[390, 844], [820, 1180], [1440, 900]]) {
  test(`invoicing: details and the void confirmation fit at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    const writes = await mockFinance(page);
    await page.goto("/invoicing", { waitUntil: "domcontentloaded" });
    await expect(page.getByText("INV-202612-001-0001").first()).toBeVisible();
    await expectNoSidewaysScroll(page);
    await page.screenshot({ path: testInfo.outputPath(`invoicing-list-${width}.png`) });
    await page.getByText("INV-202612-001-0001").first().click();
    // The navigation must not cover the top of the open invoice.
    await page.getByRole("button", { name: "Close", exact: true }).click({ trial: true });
    const voidButton = page.getByRole("button", { name: "Void invoice" });
    await voidButton.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(`invoicing-detail-${width}.png`) });
    await voidButton.click();
    const dialog = page.getByRole("alertdialog", { name: "Void INV-202612-001-0001?" });
    await expect(dialog).toContainText("has already been received, and voiding does not refund it");
    await expectOnScreen(page, dialog);
    await expectNoSidewaysScroll(page);
    await page.screenshot({ path: testInfo.outputPath(`invoicing-void-${width}.png`) });

    // Escape cancels the confirmation only; the invoice stays open behind it.
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(voidButton).toBeVisible();
    await expect(voidButton).toBeFocused();
    expect(writes).toEqual([]);

    await voidButton.click();
    await dialog.getByRole("button", { name: "Void invoice" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(voidButton).toHaveCount(0);
    expect(writes).toEqual([["PATCH", "/api/invoices/1", { status: "VOID" }]]);
  });

  test(`accounting: the ledger and new entry form fit at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    await mockFinance(page);
    await page.goto("/accounting", { waitUntil: "domcontentloaded" });
    await expect(page.getByText("Hosting 1").first()).toBeVisible();
    await expectNoSidewaysScroll(page);
    for (const label of ["Paid revenue", "Paid expenses", "Net profit", "Open receivables", "Pending payables"]) {
      await expect(page.locator("#accounting-summary").getByText(label, { exact: true })).toBeVisible();
    }
    await page.screenshot({ path: testInfo.outputPath(`accounting-${width}.png`), fullPage: true });
    await page.getByRole("button", { name: "Add transaction" }).click();
    const form = page.getByRole("dialog", { name: "Manual entry" });
    await expect(form).toBeVisible();
    await expectNoSidewaysScroll(page);
    await page.screenshot({ path: testInfo.outputPath(`accounting-form-${width}.png`) });
    await form.getByRole("button", { name: "Close", exact: true }).click();
    await expect(form).toHaveCount(0);
  });
}

test("a partly failed bulk archive keeps the failed invoice and says why", async ({ page }) => {
  await mockFinance(page);
  await page.goto("/invoicing", { waitUntil: "domcontentloaded" });
  await page.getByRole("checkbox", { name: "Select invoice INV-202612-001-0001" }).check();
  await page.getByRole("checkbox", { name: "Select invoice INV-202612-001-0002" }).check();
  await page.getByRole("button", { name: "Archive", exact: true }).click();
  await page.getByRole("alertdialog", { name: "Archive 2 invoices?" }).getByRole("button", { name: "Archive" }).click();
  await expect(page.getByText("1 of 2 was not archived. INV-202612-001-0002: A payment link is still open.").first()).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Select invoice INV-202612-001-0001" })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: "Select invoice INV-202612-001-0002" })).toBeVisible();
});

test("a partly failed bulk archive in Accounting reports each failure", async ({ page }) => {
  await mockFinance(page);
  await page.goto("/finance/transactions", { waitUntil: "domcontentloaded" });
  const ledger = page.locator("#accounting-ledger");
  await ledger.getByRole("checkbox", { name: "Select accounting entry 1" }).check();
  await ledger.getByRole("checkbox", { name: "Select accounting entry 2" }).check();
  await page.getByRole("button", { name: "Archive", exact: true }).click();
  await page.getByRole("alertdialog", { name: "Archive 2 accounting entries?" }).getByRole("button", { name: "Archive" }).click();
  await expect(page.getByText("1 of 2 was not archived. Hosting 2: A payment link is still open.").first()).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Select accounting entry 1" })).toHaveCount(0);
});
