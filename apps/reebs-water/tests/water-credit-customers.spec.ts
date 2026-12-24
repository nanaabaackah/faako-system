import { expect, test } from "@playwright/test";
import { waterJson } from "./waterApi";
import { injectAxe, checkA11y } from "axe-playwright";

for (const [width, theme] of [[320, "dark"], [1440, "light"]] as const) {
  test(`customer editing and Water credit use Faako dialogs at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: theme });
    const user = { id: 1, fullName: "Water Admin", role: "admin", email: "admin@example.test" };
    let customer = { id: 2, name: "Credit Customer", phone: "0241234567", email: "" };
    const sale = { id: 5, customerId: 2, customerName: customer.name, productKey: "gwater-15pk", productName: "GWater",
      quantity: 2, unitPrice: 3000, totalAmount: 6000, balanceDueCents: 6000, collectedCents: 0, amountPaidCents: 0,
      paymentStatus: "unpaid", paymentMethod: "credit", applicationCount: 0, date: "2026-10-01" };
    const dashboard = { product: { key: "gwater-15pk", name: "GWater", pricing: { retailPrice: 3000, companyPrice: 3000, bulkPrice: 3000, bulkThreshold: 10 } },
      permissions: { canRecordSales: true, canManagePricing: true, canViewCost: true, canViewFinance: true },
      sales: [sale], restocks: [], adjustments: [], expenses: [], collections: [], summary: {} };
    const writes: Record<string, unknown>[] = [];
    await page.addInitScript((value) => localStorage.setItem("reebs_auth_user", JSON.stringify(value)), user);
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (!["127.0.0.1", "localhost"].includes(url.hostname)) return route.abort();
      if (!url.pathname.startsWith("/api/")) return route.continue();
      if (/auth\/session|authSession/i.test(url.pathname)) return route.fulfill({ json: user });
      if (url.pathname.endsWith("/customers")) {
        if (route.request().method() === "PUT") {
          const body = route.request().postDataJSON(); writes.push(body); customer = { ...customer, ...body };
          return route.fulfill({ json: customer });
        }
        return route.fulfill({ json: url.searchParams.has("id") ? { scope: "water", customer, permissions: { canEditCustomer: true },
          waterTotals: { sales: 1, revenue: 6000, outstandingCents: 6000, legacyPaidCents: 0 }, waterCredit: { availableCents: 2500, needingReviewCents: 700,
            needingReview: [{ id: 41, reference: "WATER-REVIEW-41", paidAt: "2026-11-02T10:00:00Z", heldCents: 700,
              reason: "Part of this payment was reversed without a recorded correction." }] }, waterSales: [sale] } : [customer] });
      }
      if (url.pathname.endsWith("/water")) {
        if (route.request().method() === "POST") writes.push(route.request().postDataJSON());
        return route.fulfill({ json: waterJson(route.request().url(), dashboard) });
      }
      return route.fulfill({ json: [] });
    });
    await page.goto("/customers");
    // The whole row opens the customer; there is no separate open button.
    const open = page.getByRole("row", { name: "Open customer Credit Customer" });
    await expect(page.getByRole("button", { name: "Open customer Credit Customer" })).toHaveCount(0);
    await open.click();
    const drawer = page.getByRole("dialog", { name: "Credit Customer", exact: true });
    await expect(drawer.getByText("Credit", { exact: true })).toBeVisible();
    // Held credit is listed for review, apart from the spendable amount.
    const review = drawer.getByRole("region", { name: "Credit needing review" });
    await expect(review).toContainText("7.00 held until an owner reviews it");
    await expect(review.getByRole("listitem")).toHaveText(/WATER-REVIEW-41.*02 Nov 2026.*7\.00 held.*reversed without a recorded correction/);
    await expect(drawer.getByText("Credit", { exact: true }).locator("..").locator("dd")).toContainText("25.00");
    await drawer.getByLabel("Phone", { exact: true }).fill("0247654321");
    await drawer.getByRole("button", { name: "Save customer", exact: true }).click();
    // Success is a toast, outside the drawer, bottom right.
    await expect(page.locator(".ui-toast").filter({ hasText: "Customer details saved." })).toBeVisible();
    expect(writes[0]).toMatchObject({ id: 2, phone: "0247654321" });
    await injectAxe(page); await checkA11y(page, ".water-customer-drawer", { detailedReport: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`customer-${width}-${theme}.png`), fullPage: true });
    await drawer.getByRole("button", { name: "Close", exact: true }).click();
    await expect(open).toBeFocused();
    await page.goto("/orders");
    await expect(page.getByRole("region", { name: "Water order summary" })).toContainText("60.00");
    // Payments live in the order window: no payment buttons on the row.
    await expect(page.getByRole("button", { name: /Payment history/ })).toHaveCount(0);
    await page.getByRole("row", { name: "Edit water order 5" }).click();
    const order = page.getByRole("dialog", { name: "Order #5" });
    await expect(order.getByRole("region", { name: "Payments" })).toContainText("No payments yet.");
    await order.getByRole("button", { name: "Record payment", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Record payment · Order #5" });
    await dialog.getByLabel("Amount received (GHS)", { exact: true }).fill("80");
    const submit = dialog.getByRole("button", { name: "Record payment", exact: true });
    await expect(submit).toBeDisabled();
    await dialog.getByRole("checkbox", { name: "Keep GH₵20.00 as customer credit" }).check();
    await injectAxe(page); await checkA11y(page, '[aria-labelledby="water-receipt-title"]', { detailedReport: true });
    await page.screenshot({ path: testInfo.outputPath(`credit-${width}-${theme}.png`), fullPage: true });
    await submit.click();
    await expect(dialog).not.toBeVisible();
    expect(writes[1]).toMatchObject({ action: "record_collection", retainCustomerCredit: true, amount: "80",
      allocations: [{ saleId: 5, amount: "60.00" }] });
    await page.getByRole("row", { name: "Edit water order 5" }).click();
    await order.getByRole("button", { name: "Use customer credit", exact: true }).click();
    const credit = page.getByRole("dialog", { name: "Use customer credit · Order #5" });
    const useCredit = credit.getByRole("button", { name: "Use credit", exact: true });
    await expect(credit).toContainText("GH₵25.00 available");
    await expect(useCredit.locator(".portal-action__label")).toBeVisible();
    // Part of the credit can be used, never more than the credit or the balance.
    const creditAmount = credit.getByLabel("Credit to use (GHS)", { exact: true });
    await creditAmount.fill("30");
    await expect(credit.getByRole("alert")).toHaveText("Enter up to GH₵25.00.");
    await expect(useCredit).toBeDisabled();
    await creditAmount.fill("10");
    await expect(useCredit).toBeEnabled();
    await useCredit.click();
    await expect(credit).not.toBeVisible();
    expect(writes[2]).toMatchObject({ action: "apply_customer_credit", amount: "10.00", saleId: 5 });
  });
}
