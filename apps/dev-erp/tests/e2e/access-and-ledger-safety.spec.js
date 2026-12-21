import { expect, test } from "@playwright/test";

test.describe.configure({ timeout: 60_000 });
const org = { id: 1, name: "Faako", slug: "faako" };
const person = (role) => ({ id: 1, userId: 1, organizationId: 1, fullName: "Test User", email: "user@example.invalid", roleName: role.name, role });
const admin = person({ name: "Admin", permissions: null });
const entry = (id, status) => ({ id, organization: org, type: "EXPENSE", status, currency: "GHS", amount: 250, serviceName: `Hosting ${id}`, source: "MANUAL", paidAt: status === "PAID" ? "2026-12-02T00:00:00.000Z" : null, dueAt: "2026-12-28T00:00:00.000Z", createdAt: "2026-12-01T00:00:00.000Z" });

async function mockApi(page, user) {
  await page.addInitScript((value) => localStorage.setItem("user", JSON.stringify(value)), user);
  await page.route("**/api/**", async (route) => {
    const { pathname } = new URL(route.request().url());
    if (!pathname.startsWith("/api/")) return route.continue();
    const reply = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (pathname === "/api/auth/session") return reply({ user, csrfToken: "csrf-token" });
    if (pathname === "/api/organizations") return reply([org]);
    if (pathname === "/api/alerts/preferences" || pathname === "/api/reports") return reply({ error: "Only the platform administrator can do this." }, 403);
    if (pathname === "/api/accounting/entries") return reply({ entries: [entry(1, "PENDING"), entry(2, "PAID")], faakoStatus: "ok" });
    return reply({ notifications: [], unreadCount: 0, enabled: false, links: [], payments: [], creditNotes: [] });
  });
}

test("an organisation admin sees who controls platform alerts, and no alert form", async ({ page }, testInfo) => {
  await mockApi(page, admin);
  await page.goto("/settings/notifications", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("only the platform administrator can change them")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save preferences" })).toHaveCount(0);
  await page.goto("/settings", { waitUntil: "domcontentloaded" });
  await expect(page.getByText(/^Dev ERP \d+\.\d+\.\d+/)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("settings-organisation-admin.png") });
  await page.goto("/reports", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Only the platform administrator can do this.").first()).toBeVisible();
});

test("a role with no known module sees only its own account", async ({ page }) => {
  await mockApi(page, person({ name: "Landlord", permissions: { modules: [] } }));
  await page.goto("/accounting", { waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.locator('a[href^="/finance"], a[href^="/settings"]')).toHaveCount(0);
});

test("a paid ledger entry can be archived but not deleted", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page, admin);
  await page.goto("/finance/transactions", { waitUntil: "domcontentloaded" });
  const openMenu = async (name) => {
    const row = page.locator(".table-row", { hasText: name }).first();
    await row.locator(".row-actions button").first().click();
    return page.getByRole("menu").first();
  };
  let menu = await openMenu("Hosting 1");
  await expect(menu.getByRole("button", { name: "Delete" })).toBeVisible();
  await page.reload({ waitUntil: "domcontentloaded" });
  menu = await openMenu("Hosting 2");
  await expect(menu.getByRole("button", { name: "Archive" })).toBeVisible();
  await expect(menu.getByRole("button", { name: "Delete" })).toHaveCount(0);
});
