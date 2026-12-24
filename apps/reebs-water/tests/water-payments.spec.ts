import { expect, test } from "@playwright/test";
import { waterJson } from "./waterApi";
import { checkA11y, injectAxe } from "axe-playwright";

const admin = { id: 1, fullName: "Water Admin", role: "admin", email: "admin@example.test" };
const day = (offset: number) => {
  const value = new Date();
  value.setUTCDate(value.getUTCDate() + offset);
  return value.toISOString().slice(0, 10);
};
const line = (id: number, productKey: string, totalAmount: number, extra: Record<string, unknown> = {}) => ({
  id, orderId: id, productKey, quantity: 1, unitPrice: totalAmount, standardUnitPrice: totalAmount, totalAmount,
  unitCostAtSaleCents: 1000, customerId: 2, customerName: "Ama Mensah", saleChannel: "retail", paymentMethod: "credit",
  paymentStatus: "unpaid", amountPaidCents: 0, collectedCents: 0, balanceDueCents: totalAmount, applicationCount: 0,
  dueDate: null, date: day(-20), createdAt: `${day(-20)}T09:00:00Z`, updatedAt: `${day(-20)}T09:00:00Z`, ...extra,
});
const receipt = (id: number, saleId: number, productKey: string, extra: Record<string, unknown> = {}) => ({
  id, applicationId: id + 1000, saleId, productKey, customerId: 2, customerName: "Ama Mensah", reference: `WATER-${id}`,
  method: "Cash", source: "MANUAL", verificationStatus: "MANUAL", status: "PAID", applicationStatus: "APPLIED",
  paidAt: `${day(-10)}T10:00:00Z`, appliedAt: `${day(-10)}T10:00:00Z`, ...extra,
});
const base = {
  permissions: { canRecordSales: true, canManagePricing: true, canOverridePrice: true, canViewCost: true, canViewFinance: true, canReconcilePayments: true },
  summary: {}, restocks: [], adjustments: [], expenses: [],
};
const dashboards = {
  "gwater-15pk": { ...base,
    product: { key: "gwater-15pk", name: "15pk Gwater", pricing: { retailPrice: 2700, bulkPrice: 2600, companyPrice: 2500, bulkThreshold: 10 } },
    sales: [
      line(81, "gwater-15pk", 6000, { paymentStatus: "paid", amountPaidCents: 6000, collectedCents: 6000, balanceDueCents: 0, applicationCount: 1 }),
      line(82, "gwater-15pk", 2700, { dueDate: day(-1), date: day(-15) }),
      line(84, "gwater-15pk", 1500, { paymentStatus: "paid", balanceDueCents: 0, legacyPaymentCompatibility: true, legacyPaidCents: 1500 }),
    ],
    collections: [receipt(501, 81, "gwater-15pk", { amountCents: 6000, receiptAmountCents: 8000, cashReceivedCents: 8000 })],
  },
  "sachet-water-30pk": { ...base,
    product: { key: "sachet-water-30pk", name: "30pcs sachet water", pricing: { retailPrice: 1200, bulkPrice: 1100, companyPrice: 1000, bulkThreshold: 10 } },
    sales: [line(83, "sachet-water-30pk", 2400, { dueDate: day(5), date: day(-9) })],
    collections: [receipt(502, 83, "sachet-water-30pk", { amountCents: 1000, receiptAmountCents: 1000, cashReceivedCents: 0,
      applicationStatus: "REVERSED", supersededAt: `${day(-8)}T10:00:00Z`, correctionReason: "Wrong amount entered." })],
  },
};
const credits = {
  availableCents: 2000,
  available: [{ id: 501, reference: "WATER-501", paidAt: `${day(-10)}T10:00:00Z`, customerId: 2, customerName: "Ama Mensah", availableCents: 2000 }],
  needingReviewCents: 700,
  needingReview: [{ id: 41, reference: "WATER-REVIEW-41", paidAt: `${day(-30)}T10:00:00Z`, customerId: 3, customerName: "Kofi Boateng",
    heldCents: 700, reason: "Part of this payment was reversed without a recorded correction." }],
};

for (const [width, theme] of [[320, "dark"], [1440, "light"]] as const) {
  test(`Payments lists receipts, open balances, credit and reconciliation at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: theme });
    await page.addInitScript((value) => localStorage.setItem("reebs_auth_user", JSON.stringify(value)), admin);
    await page.route((url) => url.pathname.startsWith("/api/"), async (route) => {
      const url = new URL(route.request().url());
      const endpoint = url.pathname.split("/").pop();
      if (["authSession", "session"].includes(endpoint || "")) return route.fulfill({ json: admin });
      if (endpoint !== "water") return route.fulfill({ json: [] });
      const key = url.searchParams.get("productKey") || "gwater-15pk";
      const json = waterJson(route.request().url(), dashboards[key], dashboards);
      return route.fulfill({ json: url.searchParams.get("scope") === "all" ? { ...json, credits } : json });
    });

    await page.goto("/payments");
    const card = page.locator("#water-payments");
    await expect(page.getByRole("heading", { level: 1, name: "Payments" })).toBeVisible({ timeout: 30_000 });
    await expect(card.getByRole("heading", { name: "All payments" })).toBeVisible();
    const kept = card.getByRole("row").filter({ hasText: "WATER-501" });
    await expect(kept).toContainText("Order #81 · 15pk GwaterGH₵60.00");
    await expect(kept).toContainText("GH₵80.00");
    await expect(kept).toContainText("GH₵20.00");
    await expect(kept).toContainText("Applied");
    await expect(card.getByRole("row").filter({ hasText: "WATER-502" })).toContainText("Corrected");
    // A corrected receipt stays listed but is not money received.
    await expect(card.locator("tfoot")).toContainText("2 payments");
    await expect(card.locator("tfoot")).toContainText("GH₵80.00");
    await expect(card.getByRole("button", { name: "Move payment WATER-502" })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await injectAxe(page);
    await checkA11y(page, "#water-payments", { detailedReport: true });
    await page.screenshot({ path: testInfo.outputPath(`payments-all-${width}-${theme}.png`), fullPage: true });
    await card.getByRole("button", { name: "Move payment WATER-501" }).click();
    const move = page.getByRole("dialog", { name: "Move payment WATER-501", exact: true });
    await expect(move.getByLabel("Amount for Order #81 · 15pk Gwater")).toHaveValue("60.00");
    await move.getByRole("button", { name: "Cancel", exact: true }).click();

    await card.getByRole("button", { name: "Outstanding", exact: true }).click();
    await expect(page).toHaveURL(/\/payments\?view=outstanding$/);
    await expect(card.getByText("Outstanding", { exact: true }).locator("..").locator("dd")).toHaveText("GH₵51.00 · 2 orders");
    await expect(card.getByText("Overdue", { exact: true }).first().locator("..").locator("dd")).toHaveText("GH₵27.00 · 1 order");
    await expect(card.locator("tbody tr")).toHaveCount(2);
    await expect(card.locator("tbody tr").first()).toContainText("#82");
    await card.getByRole("button", { name: "Overdue", exact: true }).click();
    await expect(card.locator("tbody tr")).toHaveCount(1);
    await expect(card.locator("tbody tr")).toContainText("Overdue ·");
    await card.getByRole("button", { name: "Record payment for water order 82" }).click();
    await expect(page.getByRole("dialog", { name: "Record payment · Order #82", exact: true })).toBeVisible();
    await page.getByRole("dialog", { name: /^Record payment/ }).getByRole("button", { name: "Close", exact: true }).click();

    await card.getByRole("button", { name: "Credits", exact: true }).click();
    await expect(card.getByText("Available credit", { exact: true }).first().locator("..").locator("dd")).toHaveText("GH₵20.00 · 1 customer");
    await expect(card.getByRole("row").filter({ hasText: "Ama Mensah" })).toContainText("GH₵20.00");
    await expect(card.getByRole("list", { name: "Credit needing review" })).toContainText("WATER-REVIEW-41 · Kofi Boateng");
    await checkA11y(page, "#water-payments", { detailedReport: true });
    await page.screenshot({ path: testInfo.outputPath(`payments-credits-${width}-${theme}.png`), fullPage: true });

    await card.getByRole("button", { name: "Reconciliation", exact: true }).click();
    await expect(card.getByRole("list", { name: "Needs attention" })).toContainText("1 order line marked paid with no payment recorded (GH₵15.00)");
    await expect(card.getByRole("list", { name: "Needs attention" })).toContainText("1 payment holding GH₵7.00");
    await expect(card.getByRole("list", { name: "Corrections and moves" })).toContainText("WATER-502 · Corrected");
    await expect(card.getByRole("list", { name: "Corrections and moves" })).toContainText("Wrong amount entered.");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`payments-reconciliation-${width}-${theme}.png`), fullPage: true });
  });
}
