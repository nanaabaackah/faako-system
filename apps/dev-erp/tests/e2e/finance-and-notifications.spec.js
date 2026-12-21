import { expect, test } from "@playwright/test";

test.describe.configure({ timeout: 60_000 });
const user = { id: 1, organizationId: 7, organization: { id: 7, name: "Faako" }, fullName: "Ama Owusu", role: { name: "Admin", permissions: { modules: [] } }, disabledModules: [] };
const entry = (id, type, status, serviceName) => ({ id, source: "MANUAL", type, status, currency: "GHS", amount: 120, serviceName, organization: { id: 7, name: "Faako" }, createdAt: "2026-12-01T00:00:00Z", dueAt: "2026-12-20T00:00:00Z", paidAt: status === "PAID" ? "2026-12-02T00:00:00Z" : null });
const figures = { paidRevenue: 1200, paidExpenses: 300, openReceivables: 750, pendingPayables: 60 };

async function mockApi(page) {
  await page.addInitScript((stored) => localStorage.setItem("faako_user", JSON.stringify(stored)), user);
  await page.route((url) => url.pathname.startsWith("/api/"), async (route) => {
    const { pathname, searchParams } = new URL(route.request().url());
    const reply = (body) => route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
    if (pathname === "/api/auth/session") return reply({ user, csrfToken: "csrf-token" });
    if (pathname === "/api/notifications/summary") return reply({ counts: { "/finance": 3 }, unavailable: [], incidentUnreadCount: 1, activeIncidentCount: 1 });
    if (pathname === "/api/monitoring/notifications") return reply({ notifications: [{ id: 5, incidentId: 9, type: "OPENED", title: "Website is offline", message: "Two checks failed.", readAt: null, createdAt: "2026-12-20T08:00:00Z", incident: { severity: "CRITICAL" } }], nextBeforeId: null, unreadCount: 1 });
    if (pathname === "/api/reports/email-deliveries") {
      return reply(searchParams.get("beforeId")
        ? { deliveries: [{ id: 1, kind: "WEEKLY_REPORT", recipients: ["ama@example.com"], status: "SENT", errorCode: null, createdAt: "2026-12-14T08:00:00Z" }], nextBeforeId: null }
        : { deliveries: [{ id: 3, kind: "INVOICE", recipients: ["client@example.com"], status: "SENT", errorCode: null, createdAt: "2026-12-20T08:00:00Z" }, { id: 2, kind: "QUOTATION", recipients: ["other@example.com"], status: "FAILED", errorCode: "422", createdAt: "2026-12-19T08:00:00Z" }], nextBeforeId: 2 });
    }
    if (pathname === "/api/dashboard/work-counts") return reply({ counts: { projects: 4, proposals: 2, bookings: 3 } });
    if (pathname === "/api/dashboard") return reply({ totalOrganizations: 1, organizations: [], status: { portfolioDb: "ok" }, siteStatus: { sites: [] }, apiSurfaces: [], range: { key: "7d", label: "Last 7 days" } });
    if (pathname === "/api/accounting/summary") return reply({ ghs: figures, counts: { paidRevenue: 3, paidExpenses: 1, openReceivables: 2, pendingPayables: 1 }, currencies: [{ currency: "CAD", ...figures }, { currency: "GHS", ...figures }], conversion: { from: "CAD", to: "GHS", rate: 8, applied: true }, faakoStatus: "ok" });
    if (pathname === "/api/accounting/entries") return reply({ entries: [entry(1, "EXPENSE", "PENDING", "Hosting"), entry(2, "REVENUE", "PAID", "Website build")], faakoStatus: "ok" });
    if (pathname === "/api/organizations") return reply([{ id: 7, name: "Faako" }]);
    if (pathname === "/api/bookings") return reply([]);
    return reply({ notifications: [], unreadCount: 0, links: [], payments: [], logs: [], providers: [], invoices: [] });
  });
}
// The page body clips its own overflow, so check the content as well as the document.
const noSidewaysScroll = async (page) => {
  expect(await page.locator(".erp-page-body .page").evaluate((element) => Math.ceil(element.getBoundingClientRect().right) - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
};

for (const width of [390, 1440]) {
  test(`each Finance page shows its own records at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await mockApi(page);
    await page.goto("/finance", { waitUntil: "domcontentloaded" });
    await expect(page.locator("#accounting-summary")).toContainText("Net profit");
    await expect(page.locator("#accounting-ledger")).toHaveCount(0);
    await noSidewaysScroll(page);
    await page.screenshot({ path: testInfo.outputPath(`finance-${width}.png`) });
    await page.goto("/finance/expenses", { waitUntil: "domcontentloaded" });
    await expect(page.locator("#accounting-ledger")).toContainText("Hosting");
    await expect(page.locator("#accounting-ledger")).not.toContainText("Website build");
    await page.goto("/finance/transactions", { waitUntil: "domcontentloaded" });
    await expect(page.locator("#accounting-ledger")).toContainText("Website build");
    await page.goto("/finance/reports", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("row", { name: /^Net/ })).toContainText("900.00");
    await noSidewaysScroll(page);
    await page.screenshot({ path: testInfo.outputPath(`reports-${width}.png`) });
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export transactions" }).click();
    expect((await download).suggestedFilename()).toMatch(/^transactions_mtd_\d{4}-\d{2}-\d{2}\.csv$/);
  });

  test(`notifications and dashboard cards at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await mockApi(page);
    await page.goto("/notifications", { waitUntil: "domcontentloaded" });
    await expect(page.getByText("Website is offline")).toBeVisible();
    await expect(page.getByText("client@example.com")).toBeVisible();
    await expect(page.getByText("Failed", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Load more" }).click();
    await expect(page.getByText("Weekly report")).toBeVisible();
    await noSidewaysScroll(page);
    await page.screenshot({ path: testInfo.outputPath(`notifications-${width}.png`) });
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    const cards = page.locator(".dashboard-overview-metric");
    await expect(cards).toHaveCount(6);
    await expect(cards.filter({ hasText: "Active projects" })).toContainText("4");
    await expect(cards.filter({ hasText: "Spent" })).toHaveAttribute("href", "/finance/expenses");
    await page.screenshot({ path: testInfo.outputPath(`dashboard-${width}.png`) });
  });
}
