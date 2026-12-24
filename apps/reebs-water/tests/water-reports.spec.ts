import { expect, test } from "@playwright/test";
import { checkA11y, injectAxe } from "axe-playwright";
import { readFile } from "node:fs/promises";

const owner = { id: 1, fullName: "Water Owner", role: "owner", email: "owner@example.test" };
const permissions = { canRecordSales: true, canManagePricing: true, canOverridePrice: true, canViewCost: true, canViewFinance: true, canReconcilePayments: true };
const dashboard = {
  permissions, summary: {}, restocks: [], sales: [], collections: [], expenses: [], adjustments: [],
  product: { key: "gwater-15pk", name: "15pk Gwater", pricing: { retailPrice: 2700, bulkPrice: 2600, companyPrice: 2500, bulkThreshold: 10 } },
};
const salesReport = (from: string | null, to: string | null) => ({
  key: "sales", title: "Sales by product", timeZone: "Africa/Accra", currency: "GHS",
  period: { basis: "Order date", from, to },
  columns: [
    { key: "product", label: "Product", type: "text" },
    { key: "orders", label: "Orders", type: "count" },
    { key: "packs", label: "Packs sold", type: "count", perProduct: true },
    { key: "salesCents", label: "Sales", type: "money" },
    { key: "balanceCents", label: "Balance due", type: "money" },
  ],
  rows: [
    { product: "15pk Gwater", orders: 3, packs: 6, salesCents: 10500, balanceCents: 4500 },
    { product: "Sachet bag", orders: 1, packs: 2, salesCents: 2400, balanceCents: 2400 },
  ],
  totals: { product: "All products", orders: 3, packs: null, salesCents: 12900, balanceCents: 6900 },
  notes: ["An order with several products counts once in the total and once for each of its products."],
});
const outstandingReport = (phones: boolean) => ({
  key: "outstanding", title: "Outstanding and ageing", timeZone: "Africa/Accra", currency: "GHS",
  period: { basis: "As of today", asOf: "2026-12-24" },
  columns: [
    { key: "customer", label: "Customer", type: "text" },
    ...(phones ? [{ key: "phone", label: "Phone", type: "text" }] : []),
    { key: "openOrders", label: "Open orders", type: "count" },
    { key: "balanceCents", label: "Balance due", type: "money" },
    { key: "overdue60Cents", label: "31–60 days overdue", type: "money" },
    { key: "noDueDateCents", label: "No due date", type: "money" },
  ],
  rows: [{ customer: "Kofi Boateng", openOrders: 1, balanceCents: 3000, overdue60Cents: 3000, noDueDateCents: 0 }],
  totals: { customer: "1 customer", openOrders: 1, balanceCents: 3000, overdue60Cents: 3000, noDueDateCents: 0 },
  notes: ["Orders recorded before due dates existed have no due date and are not aged."],
});

for (const [width, theme] of [[320, "dark"], [1440, "light"]] as const) {
  test(`an owner reads reports by period and exports them at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: theme });
    await page.addInitScript((value) => localStorage.setItem("reebs_auth_user", JSON.stringify(value)), owner);
    const reads: URL[] = [];
    await page.route((url) => url.pathname.startsWith("/api/"), async (route) => {
      const url = new URL(route.request().url());
      const endpoint = url.pathname.split("/").pop();
      if (["authSession", "session"].includes(endpoint || "")) return route.fulfill({ json: owner });
      if (endpoint !== "water") return route.fulfill({ json: [] });
      const report = url.searchParams.get("report");
      if (!report) return route.fulfill({ json: url.searchParams.get("scope") === "all" ? { ...dashboard, view: "all-products" } : dashboard });
      reads.push(url);
      const built = report === "sales" ? salesReport(url.searchParams.get("from"), url.searchParams.get("to"))
        : outstandingReport(url.searchParams.get("includePhone") === "1");
      if (url.searchParams.get("format") === "csv") {
        return route.fulfill({ json: { filename: `reebs-water-${report}.csv`, rowCount: built.rows.length,
          csv: `Customer${built.columns.some((column) => column.key === "phone") ? ",Phone" : ""}\r\nKofi Boateng\r\n` } });
      }
      return route.fulfill({ json: { report: built } });
    });

    await page.goto("/reports");
    await expect(page.getByRole("heading", { level: 1, name: "Reports" })).toBeVisible({ timeout: 30_000 });
    const card = page.locator("#water-reports");
    await expect(card.getByRole("heading", { name: "Sales by product" })).toBeVisible();
    await expect(card.getByText("By order date, Ghana time.")).toBeVisible();
    const table = card.getByRole("region", { name: "Sales by product table" });
    await expect(table.getByRole("row").filter({ hasText: "Sachet bag" })).toContainText("GH₵24.00");
    await expect(table.locator("tfoot")).toContainText("All products");
    await expect(table.locator("tfoot")).toContainText("GH₵129.00");
    // This month, in Ghana time, is the default period.
    expect(reads[0].searchParams.get("from")).toMatch(/^\d{4}-\d{2}-01$/);

    await card.getByRole("button", { name: "All time" }).click();
    await expect.poll(() => reads.at(-1)?.searchParams.has("from")).toBe(false);
    await card.getByRole("button", { name: "Custom", exact: true }).click();
    await expect(card.getByRole("button", { name: "Report from" })).toBeVisible();

    await card.getByRole("button", { name: "Outstanding and ageing" }).click();
    await expect(page).toHaveURL(/\/reports\?report=outstanding$/);
    await expect(card.getByText("As of 24 Dec 2026.")).toBeVisible();
    await expect(card.getByRole("button", { name: "This month" })).toHaveCount(0);
    await expect(card.getByRole("region", { name: "Outstanding and ageing table" })).toContainText("Kofi Boateng");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await injectAxe(page);
    await checkA11y(page, "#water-reports", { detailedReport: true });
    await page.screenshot({ path: testInfo.outputPath(`water-reports-${width}-${theme}.png`), fullPage: true });

    await card.getByLabel("Include phone numbers in the export").check();
    const download = page.waitForEvent("download");
    await card.getByRole("button", { name: "Export CSV" }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe("reebs-water-outstanding.csv");
    expect(await readFile(await file.path(), "utf8")).toContain("Customer,Phone");
    expect(reads.at(-1)?.searchParams.get("format")).toBe("csv");
    expect(reads.at(-1)?.searchParams.get("includePhone")).toBe("1");
  });
}

test("staff are told reports belong to owners and admins", async ({ page }) => {
  const staff = { id: 2, fullName: "Water Staff", role: "water", email: "staff@example.test" };
  await page.addInitScript((value) => localStorage.setItem("reebs_auth_user", JSON.stringify(value)), staff);
  let reportRequests = 0;
  await page.route((url) => url.pathname.startsWith("/api/"), async (route) => {
    const url = new URL(route.request().url());
    const endpoint = url.pathname.split("/").pop();
    if (["authSession", "session"].includes(endpoint || "")) return route.fulfill({ json: staff });
    if (endpoint !== "water") return route.fulfill({ json: [] });
    if (url.searchParams.has("report")) reportRequests += 1;
    const staffDashboard = { ...dashboard, permissions: { canRecordSales: true, canManagePricing: false, canViewCost: false, canViewFinance: false } };
    return route.fulfill({ json: url.searchParams.get("scope") === "all" ? { ...staffDashboard, view: "all-products" } : staffDashboard });
  });
  await page.goto("/reports");
  await expect(page.getByText("Reports are available to Water owners and admins.")).toBeVisible({ timeout: 30_000 });
  expect(reportRequests).toBe(0);
});
