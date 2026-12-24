import { expect, test } from "@playwright/test";
import { checkA11y, injectAxe } from "axe-playwright";
import { waterJson } from "./waterApi";

const owner = { id: 1, fullName: "Water Owner", role: "owner", email: "owner@example.test" };
const permissions = { canRecordSales: true, canManagePricing: true, canOverridePrice: true, canViewCost: true, canViewFinance: true, canReconcilePayments: true };
const defaults = () => ({
  currency: "GHS", timeZone: "Africa/Accra", creditTermsDays: 14,
  paymentMethods: { cash: true, momo: true, credit: true },
  products: [
    { key: "gwater-15pk", defaultName: "15pk Gwater", name: "15pk Gwater", bulkThreshold: 10 },
    { key: "sachet-water-30pk", defaultName: "30pcs sachet water", name: "30pcs sachet water", bulkThreshold: 10 },
  ],
});
const dashboardFor = (key: string, settings: ReturnType<typeof defaults>) => {
  const named = settings.products.map((product) => ({ key: product.key, name: product.name, packSize: 15, unit: "pack" }));
  return {
    permissions, settings, products: named,
    product: { ...named.find((product) => product.key === key), pricingConfigured: true,
      pricing: { retailPrice: 2700, bulkPrice: 2600, companyPrice: 2500, bulkThreshold: 10 } },
    productPricing: Object.fromEntries(named.map((product) => [product.key, { retailPrice: 2700, bulkPrice: 2600, companyPrice: 2500, bulkThreshold: 10 }])),
    summary: { stockOnHand: 20 }, restocks: [], sales: [], collections: [], expenses: [], adjustments: [],
  };
};

for (const [width, theme] of [[320, "dark"], [1440, "light"]] as const) {
  test(`an owner changes Water settings, and new orders follow them, at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: theme });
    await page.addInitScript((value) => localStorage.setItem("reebs_auth_user", JSON.stringify(value)), owner);
    let settings = defaults();
    const writes: Record<string, unknown>[] = [];
    await page.route((url) => url.pathname.startsWith("/api/"), async (route) => {
      const url = new URL(route.request().url());
      const endpoint = url.pathname.split("/").pop();
      if (["authSession", "session"].includes(endpoint || "")) return route.fulfill({ json: owner });
      if (endpoint !== "water") return route.fulfill({ json: [] });
      if (route.request().method() === "POST") {
        const body = route.request().postDataJSON();
        writes.push(body);
        settings = { ...settings, creditTermsDays: body.creditTermsDays,
          paymentMethods: { cash: true, ...body.paymentMethods },
          products: settings.products.map((product) => {
            const next = body.products.find((entry: { key: string }) => entry.key === product.key);
            return { ...product, name: next.name || product.defaultName, bulkThreshold: next.bulkThreshold };
          }) };
        return route.fulfill({ json: dashboardFor(body.productKey, settings) });
      }
      const key = url.searchParams.get("productKey") || "gwater-15pk";
      const byProduct = { "gwater-15pk": dashboardFor("gwater-15pk", settings), "sachet-water-30pk": dashboardFor("sachet-water-30pk", settings) };
      return route.fulfill({ json: waterJson(route.request().url(), byProduct[key as keyof typeof byProduct], byProduct) });
    });

    await page.goto("/settings");
    await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible({ timeout: 30_000 });
    const form = page.getByRole("form", { name: "Water settings" });
    await expect(form.getByRole("checkbox", { name: /Cash/ })).toBeChecked();
    await expect(form.getByRole("checkbox", { name: /Cash/ })).toBeDisabled();
    await expect(form.getByRole("checkbox", { name: "MoMo" })).toBeChecked();
    await expect(form.getByLabel("Pay-later orders are due after (days)")).toHaveValue("14");
    await expect(form.getByText("Ghana time (Africa/Accra)")).toBeVisible();
    const save = form.getByRole("button", { name: "Save settings" });
    await expect(save).toBeDisabled();

    await form.getByRole("checkbox", { name: "MoMo" }).uncheck();
    await form.getByLabel("Pay-later orders are due after (days)").fill("400");
    await expect(form.getByText("Enter a whole number of days from 0 to 365.")).toBeVisible();
    await expect(save).toBeDisabled();
    await form.getByLabel("Pay-later orders are due after (days)").fill("30");
    await form.getByLabel("Name shown for 30pcs sachet water").fill("15pk Gwater");
    await expect(form.getByRole("alert")).toHaveText("Give each product a different name.");
    await expect(save).toBeDisabled();
    await form.getByLabel("Name shown for 30pcs sachet water").fill("Sachet bag");
    await form.getByLabel("Bulk price from (packs) for 15pk Gwater").fill("12");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await injectAxe(page);
    await checkA11y(page, ".water-settings-form", { detailedReport: true });
    await page.screenshot({ path: testInfo.outputPath(`water-settings-${width}-${theme}.png`), fullPage: true });
    await save.click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]).toMatchObject({
      action: "update_water_settings", creditTermsDays: 30, paymentMethods: { momo: false, credit: true },
      products: [{ key: "gwater-15pk", name: "15pk Gwater", bulkThreshold: 12 }, { key: "sachet-water-30pk", name: "Sachet bag", bulkThreshold: 10 }],
    });
    await expect(page.getByText("Water settings saved. They apply to new orders from now on.")).toBeVisible();
    await expect(save).toBeDisabled();
    await expect(form.getByLabel("Name shown for 30pcs sachet water")).toHaveValue("Sachet bag");

    // New orders offer only the methods turned on, and use the new product names.
    await page.goto("/orders?new=1");
    const methods = page.getByRole("radiogroup", { name: "Payment method" });
    await expect(methods.getByRole("button")).toHaveText(["Cash", "Pay later"], { timeout: 30_000 });
    await page.getByRole("button", { name: "Product for line 1" }).click();
    await expect(page.getByRole("listbox").getByRole("option")).toHaveText(["15pk Gwater", "Sachet bag"]);
  });
}

test("staff see that settings belong to owners and admins", async ({ page }) => {
  const staff = { id: 2, fullName: "Water Staff", role: "water", email: "staff@example.test" };
  await page.addInitScript((value) => localStorage.setItem("reebs_auth_user", JSON.stringify(value)), staff);
  await page.route((url) => url.pathname.startsWith("/api/"), async (route) => {
    const endpoint = new URL(route.request().url()).pathname.split("/").pop();
    if (["authSession", "session"].includes(endpoint || "")) return route.fulfill({ json: staff });
    if (endpoint !== "water") return route.fulfill({ json: [] });
    const dashboard = { ...dashboardFor("gwater-15pk", defaults()), permissions: { canRecordSales: true, canManagePricing: false, canViewCost: false, canViewFinance: false } };
    return route.fulfill({ json: waterJson(route.request().url(), dashboard) });
  });
  await page.goto("/settings");
  await expect(page.getByText("Water settings are managed by owners and admins.")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("form", { name: "Water settings" })).toHaveCount(0);
});
