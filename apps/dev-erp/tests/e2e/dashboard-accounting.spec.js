import { expect, test } from "@playwright/test";

test.describe.configure({ timeout: 60_000 });
const admin = { id: 1, userId: 1, organizationId: 1, fullName: "Admin User", email: "admin@example.com", roleName: "Admin", role: { name: "Admin", permissions: null } };
const summary = (paidRevenue) => ({
  ghs: { paidRevenue, paidExpenses: 100, openReceivables: 750, pendingPayables: 60 },
  counts: { paidRevenue: 3, paidExpenses: 1, openReceivables: 2, pendingPayables: 1 },
  currencies: [
    { currency: "CAD", paidRevenue: 20, paidExpenses: 0, openReceivables: 50, pendingPayables: 0 },
    { currency: "GHS", paidRevenue: paidRevenue - 160, paidExpenses: 100, openReceivables: 350, pendingPayables: 60 },
  ],
  conversion: { from: "CAD", to: "GHS", rate: 8, applied: true }, faakoStatus: "ok",
});

for (const [width, height] of [[390, 844], [820, 1180], [1440, 900]]) {
  test(`dashboard figures follow the chosen period at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    const ranges = [];
    await page.addInitScript((user) => localStorage.setItem("user", JSON.stringify(user)), admin);
    await page.route("**/api/**", async (route) => {
      const url = new URL(route.request().url());
      if (!url.pathname.startsWith("/api/")) return route.continue();
      const reply = (body) => route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
      if (url.pathname === "/api/auth/session") return reply({ user: admin, csrfToken: "csrf-token" });
      if (url.pathname === "/api/bookings") return reply([]);
      if (url.pathname === "/api/accounting/summary") {
        const range = url.searchParams.get("range");
        ranges.push(range);
        return reply(summary(range === "all" ? 9000 : 1200));
      }
      if (url.pathname === "/api/dashboard") return reply({ totalOrganizations: 2, organizations: [], status: { portfolioDb: "ok" }, siteStatus: { sites: [] }, apiSurfaces: [], range: { key: "7d", label: "Last 7 days" } });
      return reply({ notifications: [], unreadCount: 0, counts: {}, entries: [], todos: [], items: [], logs: [], providers: [] });
    });
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    const panel = page.locator("#dashboard-accounting");
    await expect(panel.getByText("GHS 1,200.00")).toBeVisible();
    await expect(panel.getByText("CAD converted to GHS at today's rate (8.00)")).toBeVisible();
    await expect(panel.getByText("CAD 20.00 received, CAD 50.00 owed")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await panel.scrollIntoViewIfNeeded();
    await panel.screenshot({ path: testInfo.outputPath(`dashboard-accounting-${width}.png`) });
    await panel.getByRole("button", { name: "Accounting period" }).click();
    await page.getByRole("option", { name: "All time" }).click();
    await expect(panel.getByText("GHS 9,000.00")).toBeVisible();
    expect(ranges[0]).toBe("mtd");
    expect(ranges.at(-1)).toBe("all");
  });
}
