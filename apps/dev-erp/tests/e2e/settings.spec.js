import { expect, test } from "@playwright/test";

const user = { id: 1, organizationId: 7, organization: { id: 7, name: "Faako" }, fullName: "Ama Owusu", role: { name: "Admin", permissions: { modules: [] } }, disabledModules: [] };

async function mockApi(page) {
  const state = { profile: { businessName: "By Nana", defaultTaxRate: null }, saved: [], retention: { retentionDays: 60, hourlyRetentionDays: 90, dailyRetentionDays: 365, previewScheduled: false, deletionEnabled: false, backupVerifiedOn: null, lastArchival: null }, booking: { timezone: "Africa/Accra", remindersEnabled: false, defaultDurationMinutes: 60, slotStepMinutes: 30, minimumNoticeMinutes: 5, bufferMinutes: 0 } };
  await page.addInitScript((stored) => localStorage.setItem("faako_user", JSON.stringify(stored)), user);
  await page.route((url) => url.pathname.startsWith("/api/"), async (route) => {
    const { pathname } = new URL(route.request().url());
    const method = route.request().method();
    const reply = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (pathname === "/api/auth/session") return reply({ user, csrfToken: "csrf-token" });
    if (pathname === "/api/settings/organisation") {
      if (method === "PATCH") {
        const changes = route.request().postDataJSON();
        state.saved.push(changes);
        state.profile = { ...state.profile, ...changes };
      }
      return reply({ profile: state.profile });
    }
    if (pathname === "/api/alerts/preferences") return reply({ retention: state.retention });
    if (pathname === "/api/invoice-defaults") return reply({ profile: { defaultCurrency: "GHS", defaultTaxRate: 15, paymentTermsDays: 7, invoiceNotes: "Pay by mobile money." } });
    if (pathname === "/api/settings/integrations") return reply({ integrations: [{ key: "paystack", label: "Paystack", purpose: "Online payments", connected: true }, { key: "sms", label: "Text messages", purpose: "Service alerts", connected: false }] });
    if (pathname === "/api/bookings/settings") {
      if (method === "POST") state.booking = { ...state.booking, ...route.request().postDataJSON() };
      return reply(state.booking);
    }
    if (pathname === "/api/bookings/providers") return reply({ timezone: "Africa/Accra", providers: [], availableUsers: [] });
    if (pathname === "/api/organizations") return reply([{ id: 7, name: "Faako" }]);
    if (pathname === "/api/clients") return reply({ clients: [] });
    return reply({ invoices: [], notifications: [], unreadCount: 0, links: [], payments: [], reports: [] });
  });
  return state;
}

for (const width of [390, 1440]) {
  test(`business details save only what changed at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const state = await mockApi(page);
    await page.goto("/settings/organisation", { waitUntil: "domcontentloaded" });
    await expect(page.getByLabel("Business name")).toHaveValue("By Nana");
    await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
    await page.getByLabel("Phone").fill("+233 20 000 0000");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Settings saved.").first()).toBeVisible();
    expect(state.saved).toEqual([{ phone: "+233 20 000 0000" }]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
    await page.screenshot({ path: testInfo.outputPath(`organisation-${width}.png`), fullPage: true });
    await page.goto("/settings/finance", { waitUntil: "domcontentloaded" });
    await expect(page.getByLabel("Payment instructions")).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`finance-${width}.png`), fullPage: true });
  });
}

test("finance defaults save the chosen currency and numbers, and keep them after a reload", async ({ page }) => {
  const state = await mockApi(page);
  await page.goto("/settings/finance", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Currency" }).click();
  await page.getByRole("option", { name: "GHS", exact: true }).click();
  await page.getByLabel("Tax rate (%)").fill("15");
  await page.getByLabel("Days until payment is due").fill("7");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Settings saved.").first()).toBeVisible();
  expect(state.saved).toEqual([{ defaultCurrency: "GHS", defaultTaxRate: "15", paymentTermsDays: "7" }]);
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByRole("button", { name: "Currency" })).toContainText("GHS");
  await expect(page.getByLabel("Tax rate (%)")).toHaveValue("15");
});

test("data retention says whether archival is on, and what its last run did", async ({ page }) => {
  const state = await mockApi(page);
  await page.goto("/settings", { waitUntil: "domcontentloaded" });
  const panel = page.locator(".retention-summary").first().locator("..");
  await expect(panel.getByText("Automatic archival")).toBeVisible();
  await expect(panel.getByText("Archival is off until a backup restore has been checked.")).toBeVisible();
  await expect(panel.getByText("Last archival")).toHaveCount(0);

  state.retention = { ...state.retention, previewScheduled: true, deletionEnabled: true, backupVerifiedOn: "2026-12-22",
    lastArchival: { at: "2026-12-23T02:00:00.000Z", archivedChecks: 12500, expired: { hourly: 3, daily: 0, notifications: 2, suppressedEvents: 0 }, batches: 14, complete: true } };
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(panel.getByText("On, nightly at 2 am GMT")).toBeVisible();
  await expect(panel.getByText(/12,500 checks summarised, 5 old records removed$/)).toBeVisible();
  await expect(panel.getByText("Backup restore checked on 2026-12-22.", { exact: false })).toBeVisible();
});

test("appointment rules save from the settings page, and integrations show status only", async ({ page }, testInfo) => {
  const state = await mockApi(page);
  await page.goto("/settings/appointments", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Gap between appointments" }).click();
  await page.getByRole("option", { name: "15 minutes" }).click();
  await expect.poll(() => state.booking.bufferMinutes).toBe(15);
  await page.screenshot({ path: testInfo.outputPath("appointments.png"), fullPage: true });
  await page.goto("/settings/integrations", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Set up", { exact: true })).toBeVisible();
  await expect(page.getByText("Not set up", { exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("integrations.png"), fullPage: true });
});

test("a new invoice starts with the organisation's defaults", async ({ page }) => {
  await mockApi(page);
  await page.goto("/finance/invoices", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /(new|create) invoice/i }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel(/tax/i).first()).toHaveValue("15");
  await expect(dialog.getByLabel(/notes/i).first()).toHaveValue("Pay by mobile money.");
});
