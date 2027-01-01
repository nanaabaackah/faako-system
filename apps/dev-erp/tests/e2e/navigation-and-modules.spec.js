import { expect, test } from "@playwright/test";

test.describe.configure({ timeout: 60_000 });
const person = (role, disabledModules = []) => ({ id: 1, userId: 1, organizationId: 1, fullName: "Test User", email: "user@example.invalid", roleName: role.name, role, disabledModules });
const adminRole = { name: "Admin", permissions: null };
const tenantRole = { name: "Tenant", permissions: { modules: ["rent"] } };

async function mockApi(page, state) {
  await page.addInitScript((value) => localStorage.setItem("user", JSON.stringify(value)), state.user);
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (!pathname.startsWith("/api/")) return route.continue();
    const reply = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (pathname === "/api/auth/session") return reply({ user: state.user, csrfToken: "csrf-token" });
    if (pathname === "/api/notifications/summary") return reply({ counts: { "/finance": 3 }, unavailable: [], incidentUnreadCount: 0 });
    if (pathname === "/api/organizations") return reply([{ id: 1, name: "Faako", slug: "faako" }]);
    if (pathname.startsWith("/api/settings/modules")) {
      if (request.method() === "PATCH") {
        const { enabled } = request.postDataJSON();
        state.user = { ...state.user, disabledModules: enabled ? [] : ["rent"] };
      }
      return reply({
        modules: [{ key: "rent", label: "Rent", description: "Tenants, leases and rent payments.", enabled: !state.user.disabledModules.length }],
        rentObligations: { generatedAt: "2026-12-21T10:00:00.000Z", activeTenants: 1, tenants: [
          { tenantName: "Test Tenant", tenantEmail: "tenant@example.invalid", status: "ACTIVE", currency: "GHS", monthlyRent: 900, openingBalance: 0, outstandingTotal: 1800, leaseStartDate: "2026-01-01", leaseEndDate: null },
        ] },
      });
    }
    if (pathname === "/api/bookings" || pathname === "/api/roles") return reply([]);
    if (pathname === "/api/rent/dashboard" && state.user.disabledModules.length) throw new Error("Rent was requested while off");
    return reply({ notifications: [], entries: [], invoices: [], unreadCount: 0, links: [], payments: [], creditNotes: [], projects: [], users: [], roles: [], reports: [], items: [] });
  });
}

test("the menu groups modules, and Finance has one submenu", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page, { user: person(adminRole) });
  await page.goto("/finance", { waitUntil: "domcontentloaded" });
  const menu = page.getByRole("navigation", { name: "Main module navigation" });
  await expect(menu.getByRole("link")).toHaveText(["Dashboard", "Clients", "Projects", "Proposals", /Finance/, "Appointments", "Rent", "Portfolio", "System Health", "Notifications", "Settings", "Audit Logs"]);
  await expect(menu.getByRole("group")).toHaveCount(4);
  await expect(menu.getByRole("link", { name: /Finance/ })).toContainText("3");
  await expect(page.getByRole("navigation", { name: "Finance sections" }).getByRole("link")).toHaveText(["Overview", "Invoices", "Payments", "Expenses", "Transactions", "Reports"]);
  await expect(page.getByRole("navigation", { name: "Finance page tabs" })).toBeHidden();
  await page.screenshot({ path: testInfo.outputPath("menu-desktop.png") });
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("searchbox", { name: "Search pages" }).fill("invo");
  await page.getByRole("button", { name: "Finance: Invoices" }).click();
  await expect(page).toHaveURL(/\/finance\/invoices$/);
  await expect(menu.getByRole("link", { name: /Finance/ })).toHaveAttribute("aria-current", "page");
});

test("on a phone the menu is grouped and the submenu becomes tabs", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page, { user: person(adminRole) });
  await page.goto("/settings/modules", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("navigation", { name: "Settings page tabs" }).getByRole("link", { name: "Modules" })).toBeInViewport();
  await expect(page.locator(".mobile-tabbar a")).toHaveText([/Home/, /Projects/, /Finance/, /Appointments/, /Clients/]);
  await page.getByRole("button", { name: "Turn off" }).waitFor();
  await page.screenshot({ path: testInfo.outputPath("modules-phone.png") });
  await page.getByRole("button", { name: "Open navigation" }).click();
  await expect(page.getByRole("navigation", { name: "All admin modules" }).getByText("Administration")).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: testInfo.outputPath("menu-phone.png") });
});

test("old addresses open the new pages and keep their details", async ({ page }) => {
  await mockApi(page, { user: person(adminRole) });
  for (const [from, to] of [
    ["/accounting", "/finance"],
    ["/invoicing?invoiceId=41", "/finance/invoices?invoiceId=41"],
    ["/bookings#bookings-records", "/appointments#bookings-records"],
    ["/organizations", "/settings/organisations"],
    ["/user-control", "/settings/users"],
    ["/users", "/settings/users"],
    ["/reports", "/settings/notifications"],
    ["/faako-onboarding", "/clients/enquiries"],
  ]) {
    await page.goto(from, { waitUntil: "domcontentloaded" });
    await expect.poll(() => { const url = new URL(page.url()); return url.pathname + url.search + url.hash; }, { message: from }).toBe(to);
  }
});

test("Rent can be turned off after an export, and back on", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page, { user: person(adminRole) });
  await page.goto("/settings/modules", { waitUntil: "domcontentloaded" });
  const rentLink = page.getByRole("navigation", { name: "Main module navigation" }).getByRole("link", { name: "Rent" });
  await expect(rentLink).toBeVisible();
  await expect(page.getByText("GHS 1,800.00 outstanding")).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export balances" }).click();
  expect((await download).suggestedFilename()).toBe("rent_balances_2026-12-21.csv");
  await page.getByRole("button", { name: "Turn off" }).click();
  await expect(page.getByRole("alertdialog").or(page.getByRole("dialog"))).toContainText("All records are kept");
  await page.getByRole("alertdialog").or(page.getByRole("dialog")).getByRole("button", { name: "Turn off" }).click();
  await expect(rentLink).toHaveCount(0);
  await page.goto("/rent", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("This page is unavailable")).toBeVisible();
});

test("someone with only Rent sees a plain unavailable page while it is off", async ({ page }) => {
  await mockApi(page, { user: person(tenantRole, ["rent"]) });
  await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("This page is unavailable")).toBeVisible();
});
