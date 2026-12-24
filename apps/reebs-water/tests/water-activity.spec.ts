import { expect, test } from "@playwright/test";
import { checkA11y, injectAxe } from "axe-playwright";

const admin = { id: 1, fullName: "Water Admin", role: "admin", email: "admin@example.test" };
const permissions = { canRecordSales: true, canManagePricing: true, canOverridePrice: true, canViewCost: true, canViewFinance: true, canReconcilePayments: true };
const dashboard = {
  permissions, summary: {}, restocks: [], sales: [], collections: [], expenses: [], adjustments: [],
  product: { key: "gwater-15pk", name: "15pk Gwater", pricing: { retailPrice: 2700, bulkPrice: 2600, companyPrice: 2500, bulkThreshold: 10 } },
};
const entry = (id: number, label: string, details: string[] = [], extra: Record<string, unknown> = {}) => ({
  id, at: `2026-12-${String(10 + (id % 10)).padStart(2, "0")}T09:30:00.000Z`, action: "WATER_EVENT", label,
  actor: "Ama Owner", target: `Order line #${id}`, details, ...extra,
});

for (const [width, theme] of [[320, "dark"], [1440, "light"]] as const) {
  test(`an admin reads Water activity, filters it and pages back at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: theme });
    await page.addInitScript((value) => localStorage.setItem("reebs_auth_user", JSON.stringify(value)), admin);
    const reads: URL[] = [];
    await page.route((url) => url.pathname.startsWith("/api/"), async (route) => {
      const url = new URL(route.request().url());
      const endpoint = url.pathname.split("/").pop();
      if (["authSession", "session"].includes(endpoint || "")) return route.fulfill({ json: admin });
      if (endpoint !== "water") return route.fulfill({ json: [] });
      if (!url.searchParams.has("activity")) {
        return route.fulfill({ json: url.searchParams.get("scope") === "all" ? { ...dashboard, view: "all-products" } : dashboard });
      }
      reads.push(url);
      if (url.searchParams.get("type") === "payments") {
        return route.fulfill({ json: { entries: [entry(30, "Payment moved", ["Recorded against the wrong order."])], nextBefore: null } });
      }
      if (url.searchParams.get("before") === "40") {
        return route.fulfill({ json: { entries: [entry(39, "Order recorded", ["GH₵60.00"])], nextBefore: null } });
      }
      return route.fulfill({ json: { entries: [
        entry(41, "Settings changed", ["Credit terms: 14 days → 30 days", "MoMo: on → off"], { target: null }),
        entry(40, "Payment recorded", ["15pk Gwater", "GH₵80.00", "GH₵20.00 kept as credit"]),
      ], nextBefore: 40 } });
    });

    await page.goto("/activity");
    await expect(page.getByRole("heading", { level: 1, name: "Activity" })).toBeVisible({ timeout: 30_000 });
    const log = page.getByRole("list", { name: "All activity log" });
    await expect(log.locator(".water-activity-entry")).toHaveCount(2);
    await expect(log.locator(".water-activity-entry").first()).toContainText("Settings changed");
    await expect(log.locator(".water-activity-entry").first()).toContainText("Credit terms: 14 days → 30 days");
    await expect(log.locator(".water-activity-entry").nth(1)).toContainText("Ama Owner · Order line #40");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await injectAxe(page);
    await checkA11y(page, "#water-activity", { detailedReport: true });
    await page.screenshot({ path: testInfo.outputPath(`water-activity-${width}-${theme}.png`), fullPage: true });

    await page.getByRole("button", { name: "Show older activity" }).click();
    await expect(log.locator(".water-activity-entry")).toHaveCount(3);
    await expect(page.getByRole("button", { name: "Show older activity" })).toHaveCount(0);

    await page.getByRole("button", { name: "Payments", exact: true }).click();
    await expect(page).toHaveURL(/\/activity\?type=payments$/);
    await expect(page.getByRole("list", { name: "Payments log" })).toContainText("Payment moved");
    expect(reads.at(-1)?.searchParams.get("type")).toBe("payments");
  });
}

test("staff are told the activity log belongs to owners and admins", async ({ page }) => {
  const staff = { id: 2, fullName: "Water Staff", role: "water", email: "staff@example.test" };
  await page.addInitScript((value) => localStorage.setItem("reebs_auth_user", JSON.stringify(value)), staff);
  let activityRequests = 0;
  await page.route((url) => url.pathname.startsWith("/api/"), async (route) => {
    const url = new URL(route.request().url());
    const endpoint = url.pathname.split("/").pop();
    if (["authSession", "session"].includes(endpoint || "")) return route.fulfill({ json: staff });
    if (endpoint !== "water") return route.fulfill({ json: [] });
    if (url.searchParams.has("activity")) activityRequests += 1;
    const staffDashboard = { ...dashboard, permissions: { canRecordSales: true, canManagePricing: false, canViewCost: false, canViewFinance: false } };
    return route.fulfill({ json: url.searchParams.get("scope") === "all" ? { ...staffDashboard, view: "all-products" } : staffDashboard });
  });
  await page.goto("/activity");
  await expect(page.getByText("The Water activity log is available to owners and admins.")).toBeVisible({ timeout: 30_000 });
  expect(activityRequests).toBe(0);
});
