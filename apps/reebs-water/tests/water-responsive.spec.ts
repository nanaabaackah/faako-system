import { expect, test } from "@playwright/test";
import { waterJson } from "./waterApi";
import { checkA11y, injectAxe } from "axe-playwright";
import { openWaterModule } from "./navigation";

const adminUser = {
  id: 1,
  firstName: "Admin",
  lastName: "User",
  fullName: "Admin User",
  role: "admin",
  email: "admin@reebs.test",
};

const waterDashboard = {
  product: {
    key: "gwater-15pk",
    name: "15pk Gwater",
    inventoryProductId: 9,
    linkedVendorIds: [],
    purchaseCost: 2200,
    pricingConfigured: true,
    pricing: { retailPrice: 2700, bulkPrice: 2600, companyPrice: 2500, bulkThreshold: 10 },
  },
  permissions: {
    canRecordSales: true,
    canManagePricing: true,
    canOverridePrice: true,
    canViewCost: true,
    canViewFinance: true,
  },
  summary: {
    stockOnHand: 10,
    unitsRestocked: 10,
    unitsSold: 0,
    adjustmentUnits: 0,
    revenue: 0,
    restockSpend: 22000,
    extraExpenses: 0,
    costOfGoodsSold: 0,
    grossProfit: 0,
    netProfit: 0,
    cashCollected: 0,
    outstandingCredit: 0,
    cashSalesTotal: 0,
    momoSalesTotal: 0,
    pendingCash: 0,
    pendingMomo: 0,
    cashPosition: -22000,
    inventoryValue: 22000,
    profitabilityAvailable: true,
    missingCostSaleCount: 0,
  },
  restocks: [],
  sales: [],
  expenses: [],
  adjustments: [],
};

// The dashboard opens on This month; older fixtures need All time.
const showDashboardPeriod = async (page, label) => {
  await page.getByRole("button", { name: "Select dashboard period", exact: true }).click();
  await page.getByRole("option", { name: label, exact: true }).click();
};

const installFixtures = async (page, user = adminUser, dashboard = waterDashboard, mutations = []) => {
  await page.addInitScript((authUser) => {
    localStorage.setItem("reebs_auth_user", JSON.stringify(authUser));
  }, user);
  await page.route((url) => url.pathname.startsWith("/api/"), async (route) => {
    const endpoint = new URL(route.request().url()).pathname.split("/").pop();
    const body = endpoint === "water" && route.request().method() !== "GET" ? route.request().postDataJSON() : null;
    if (body) mutations.push(body);
    const payload = body?.action === "create_customer"
      ? { created: true, customer: { id: 501, name: body.name, phone: body.phone || null }, businessUnit: "WATER" }
      : ["authSession", "session"].includes(endpoint || "") ? user : endpoint === "water" ? waterJson(route.request().url(), dashboard) : [];
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(payload),
    });
  });
};

for (const [width, theme] of [[320, "dark"], [1440, "light"]] as const) {
  test(`Water sidebar opens real modules and retains sales drafts at ${width}px`, async ({ page }, testInfo) => {
    await installFixtures(page);
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: theme });
    await page.goto("/");
    await expect(page.locator(".water-module-kpis")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByLabel("15pk Gwater quantity", { exact: true })).toHaveCount(0);
    await expect(page.getByLabel("Restock quantity", { exact: true })).toHaveCount(0);
    const toggle = page.getByRole("button", { name: "Water navigation", exact: true });
    if (await toggle.isVisible()) await toggle.click();
    const nav = page.getByRole("navigation", { name: "REEBS Water navigation", exact: true });
    await expect(nav).toBeVisible();
    await expect(nav.getByRole("link")).toHaveText(["Dashboard", "Orders", "Customers", "Stock", "Payments", "Reports", "Settings", "Activity"]);
    await page.screenshot({ path: testInfo.outputPath(`water-sidebar-${width}.png`), fullPage: true });
    await openWaterModule(page, "Sales");
    await page.getByLabel("15pk Gwater quantity", { exact: true }).fill("3");
    await expect(page.getByLabel("Restock quantity", { exact: true })).toHaveCount(0);
    await openWaterModule(page, "Orders");
    await expect(page.getByRole("heading", { name: "Orders", exact: true }).first()).toBeVisible();
    await page.getByRole("button", { name: "Hide new order form", exact: true }).click();
    await expect(page.getByLabel("15pk Gwater quantity", { exact: true })).toHaveCount(0);
    await openWaterModule(page, "Sales");
    await expect(page.getByLabel("15pk Gwater quantity", { exact: true })).toHaveValue("3");
    await openWaterModule(page, "Customers");
    await expect(page.getByRole("heading", { name: "Customers", exact: true })).toBeVisible();
    await expect(page.getByLabel("Customer name", { exact: true })).toBeVisible();
    await openWaterModule(page, "Stock");
    await expect(page.getByLabel("Restock quantity", { exact: true })).toBeVisible();
    await expect(page.getByLabel("15pk Gwater quantity", { exact: true })).toHaveCount(0);
    for (const disabled of [false, true]) {
      const opacities = await page.locator(".ui-dropdown-field__native, .ui-date-field__native").evaluateAll((nodes, nextDisabled) => nodes.map((node) => {
        (node as HTMLInputElement).disabled = nextDisabled;
        return Number(getComputedStyle(node).opacity);
      }), disabled);
      expect(opacities.length).toBeGreaterThan(0);
      expect(Math.max(...opacities)).toBeLessThanOrEqual(0.001);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`water-stock-fields-${width}.png`), fullPage: true });
    await page.reload();
    await expect(page.getByLabel("Restock quantity", { exact: true })).toBeVisible();
    await expect(page).toHaveURL(/\/stock$/);
  });
}

test("Customers module persists through the Water API and supports search and sorting", async ({ page }) => {
  await installFixtures(page);
  const writes = [];
  await page.route((url) => url.pathname.endsWith("/water"), async (route) => {
    if (route.request().method() !== "POST") return route.fulfill({ json: waterJson(route.request().url(), waterDashboard) });
    writes.push(route.request().postDataJSON());
    return route.fulfill({ json: { created: true, customer: { id: 73, name: "Test Water buyer", phone: "0200000000" } } });
  });
  await page.goto("/customers");
  await page.getByLabel("Customer name", { exact: true }).fill("Test Water buyer");
  await page.getByLabel("Phone", { exact: true }).fill("0200000000");
  await page.getByRole("button", { name: "Add customer", exact: true }).click();
  await expect(page.getByRole("cell", { name: "Test Water buyer", exact: true })).toBeVisible();
  expect(writes).toEqual([{ action: "create_customer", name: "Test Water buyer", phone: "0200000000" }]);
  await page.getByRole("searchbox", { name: "Search Water customers" }).fill("missing");
  await expect(page.getByText("No matching Water customers.")).toBeVisible();
  await page.getByRole("searchbox", { name: "Search Water customers" }).fill("Test Water");
  await page.getByRole("button", { name: "Sort by Customer", exact: true }).click();
  await expect(page.locator('th[aria-sort="ascending"]')).toHaveText("Customer");
});

for (const width of [390, 1440]) {
  test(`populated Water ledgers sort before pagination and keep totals at ${width}px`, async ({ page }, testInfo) => {
    const dashboard = {
      ...waterDashboard,
      sales: Array.from({ length: 12 }, (_, index) => ({
        id: index + 1, date: "2026-09-26T10:00:00Z", customerName: `Customer ${index + 1}`,
        quantity: index + 1, unitPrice: 2700, totalAmount: (index + 1) * 2700,
        paymentStatus: "paid", paymentMethod: "cash",
      })),
    };
    await installFixtures(page, adminUser, dashboard);
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/orders");
    const card = page.locator(".water-module-table-card--orders");
    await expect(card.locator("tbody tr")).toHaveCount(10, { timeout: 30_000 });
    await expect(card.getByText("Showing 1-10 of 12").first()).toBeVisible();
    // Headers are hidden in the existing mobile card layout; sorting is tested
    // at desktop, while the populated mobile view is checked for overflow.
    if (width === 1440) {
      await card.getByRole("button", { name: "Sort by Qty", exact: true }).click();
      await expect(card.locator('tbody tr').first().locator('[data-label="Qty"]')).toHaveText("1");
      await card.getByRole("button", { name: "Sort by Qty", exact: true }).click();
      await expect(card.locator('tbody tr').first().locator('[data-label="Qty"]')).toHaveText("12");
      await expect(card.locator('th[aria-sort="descending"]')).toHaveText("Qty");
    }
    await card.getByRole("button", { name: "Next", exact: true }).last().click();
    await expect(card.locator("tbody tr")).toHaveCount(2);
    await expect(card.getByText("Showing 11-12 of 12").first()).toBeVisible();
    await expect(card.locator("tfoot")).toContainText("12 orders");
    await expect(card.locator('input[type="checkbox"]')).toHaveCount(0);
    const paginationOverflow = await card.locator(".table-pagination").evaluateAll((nodes) => nodes.map((node) => node.scrollWidth - node.clientWidth));
    expect(Math.max(...paginationOverflow)).toBeLessThanOrEqual(1);
    await expect(card.getByRole("button", { name: "Previous", exact: true }).first().locator("svg path")).toHaveAttribute("stroke", "currentColor");
    await expect(card.getByRole("button", { name: "Previous", exact: true }).first()).toHaveCSS("border-radius", "999px");
    await expect(card.locator(".ui-search-field__input")).toHaveCSS("border-top-width", "0px");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    await card.screenshot({ path: testInfo.outputPath(`water-ledger-${width}.png`) });
  });
}

test("Water never substitutes a current purchase price for missing historical sale costs", async ({ page }) => {
  await installFixtures(page, adminUser, {
    ...waterDashboard,
    restocks: [{ id: 1, quantity: 10, unitCost: 2200, date: "2026-09-01T00:00:00Z" }],
    sales: [{ id: 1, quantity: 2, unitPrice: 2700, totalAmount: 5400,
      paymentMethod: "cash", paymentStatus: "paid", date: "2026-09-02T00:00:00Z" }],
  });
  await page.goto("/");
  await showDashboardPeriod(page, "All time");
  await expect(page.locator(".water-module-kpi").filter({ hasText: "Revenue" }).locator("strong")).toContainText("54.00");
  await expect(page.locator(".water-module-kpi").filter({ hasText: "Net profit" }).locator("strong")).toHaveText("Unavailable");
  await expect(page.getByText("Stock costs", { exact: true }).locator("..").locator("dd")).toHaveText("Unavailable");
  await expect(page.getByText("Gross profit", { exact: true }).locator("..").locator("dd")).toHaveText("Unavailable");
});

test("new Water stock starts with an empty required purchase-cost input", async ({ page }) => {
  await installFixtures(page, adminUser, {
    ...waterDashboard, product: { ...waterDashboard.product, purchaseCost: null },
  });
  await page.goto("/stock");
  await expect(page.getByRole("heading", { level: 1, name: "Stock" })).toBeVisible({ timeout: 30_000 });
  const cost = page.getByLabel("Purchase cost per pack");
  await expect(cost).toHaveValue("");
  await expect(cost).toHaveAttribute("required", "");
});

for (const width of [320, 768, 1440]) {
  test(`Water home navigation stays inside the standalone app at ${width}px`, async ({ page }) => {
    await installFixtures(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/orders");
    await expect(page.getByRole("heading", { level: 1, name: "Orders" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toHaveCount(0);
    const home = page.getByRole("link", { name: "REEBS Water home" });
    await expect(home).toHaveAttribute("href", "/");
    await home.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
    await expect(page.locator('a[href="/admin"]')).toHaveCount(0);
    const toggle = page.getByRole("button", { name: "Water navigation", exact: true });
    if (await toggle.isVisible()) await toggle.click();
    await expect(page.locator(".water-sidebar .portal-sidebar__group-label")).toHaveText(["Operations", "Finance", "Administration"]);
    await expect(page.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

for (const theme of ["light", "dark"]) {
  test(`Water ${theme} theme supports a keyboard restock dialog without automated accessibility violations`, async ({ page }, testInfo) => {
    await installFixtures(page, adminUser, {
      ...waterDashboard,
      restocks: [{ id: 1, quantity: 10, unitCost: 2200, date: "2026-09-01T00:00:00Z" }],
    });
    await page.addInitScript((selectedTheme) => {
      localStorage.setItem("reebs_admin_preferences_1", JSON.stringify({ theme: selectedTheme, fontSize: "default" }));
    }, theme);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/stock");
    await expect(page.getByRole("heading", { level: 1, name: "Stock" })).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("html")).toHaveAttribute("data-admin-theme", theme);
    const row = page.getByRole("row", { name: "Edit restock 1", exact: true });
    await expect(row).toBeVisible();
    await injectAxe(page);
    await checkA11y(page, ".water-module-page", { detailedReport: true });
    await row.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Restock #1", exact: true });
    await expect(dialog).toBeVisible();
    const close = dialog.getByRole("button", { name: "Close", exact: true });
    await expect(dialog).toHaveCSS("position", "fixed");
    expect((await close.boundingBox())!.width).toBeGreaterThanOrEqual(44);
    expect((await close.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await dialog.locator("form").evaluate((node) => parseFloat(getComputedStyle(node).paddingLeft))).toBeGreaterThanOrEqual(16);
    const bodyGap = await dialog.locator("form").evaluate((form) => form.parentElement!.getBoundingClientRect().bottom - form.getBoundingClientRect().bottom);
    expect(bodyGap).toBeLessThanOrEqual(2);
    await expect(close).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(dialog.getByRole("button", { name: "Save changes", exact: true })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(close).toBeFocused();
    const vendor = dialog.getByRole("button", { name: "Link vendor", exact: true });
    await vendor.click();
    await expect(page.getByRole("listbox", { name: "Link vendor", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("listbox", { name: "Link vendor", exact: true })).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await expect(vendor).toBeFocused();
    await vendor.click();
    await expect(page.getByRole("listbox", { name: "Link vendor", exact: true })).toBeVisible();
    await expect(page.getByRole("option", { name: "No link", exact: true })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("listbox", { name: "Link vendor", exact: true })).toHaveCount(0);
    await expect(vendor).toBeFocused();
    await vendor.click();
    await expect(page.getByRole("listbox", { name: "Link vendor", exact: true })).toBeVisible();
    await expect(page.getByRole("option", { name: "No link", exact: true })).toBeFocused();
    await vendor.focus();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("listbox", { name: "Link vendor", exact: true })).toHaveCount(0);
    await expect(vendor).toBeFocused();
    await expect(dialog.getByLabel("Cost price per pack (GHS)")).toHaveValue("22.00");
    await checkA11y(page, '[role="dialog"]', { detailedReport: true });
    await dialog.screenshot({ path: testInfo.outputPath(`water-restock-${theme}.png`) });
    await dialog.getByRole("button", { name: "Save changes", exact: true }).scrollIntoViewIfNeeded();
    await expect(dialog.getByRole("button", { name: "Save changes", exact: true })).toBeInViewport();
    await dialog.screenshot({ path: testInfo.outputPath(`water-restock-actions-${theme}.png`) });
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(row).toBeFocused();
  });
}

test("authorized Water price overrides do not require a recorded reason", async ({ page }) => {
  const mutations = [];
  await installFixtures(page, adminUser, waterDashboard, mutations);
  await page.goto("/sales");
  await expect(page.getByRole("heading", { level: 1, name: "Orders" })).toBeVisible({ timeout: 15_000 });

  await page.getByRole("searchbox", { name: "Search or add customer name" }).fill("Walk-in customer");
  await page.getByRole("spinbutton", { name: "15pk Gwater quantity", exact: true }).fill("1");
  await page.getByRole("spinbutton", { name: "15pk Gwater price per pack", exact: true }).fill("25.00");
  await expect(page.getByText("Price override reason")).toHaveCount(0);
  await expect(page.getByText("Overrides are audited.")).toHaveCount(0);
  await page.getByRole("button", { name: "Record GH₵25.00" }).click();

  // A typed name that was not picked is created first; the sale then links by id.
  await expect.poll(() => mutations.length).toBe(2);
  expect(mutations[0]).toMatchObject({ action: "create_customer", name: "Walk-in customer" });
  expect(mutations[1]).toMatchObject({
    action: "create_order", customerId: 501,
    lines: [{ productKey: "gwater-15pk", quantity: 1, unitPrice: "25.00" }],
  });
  expect(mutations[1]).not.toHaveProperty("priceOverrideReason");
});

test("Water renders in its standalone app shell without the Portal navigation", async ({ page }) => {
  await installFixtures(page);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("link", { name: "REEBS Water home" })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Portal navigation" })).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible({ timeout: 15_000 });
});

for (const width of [320, 360, 375, 390, 414, 430, 768, 1024, 1440]) {
  test(`Water workspace fits the ${width}px viewport`, async ({ page }, testInfo) => {
    await installFixtures(page);
    await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
    await page.goto("/stock", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { level: 1, name: "Stock" })).toBeVisible({ timeout: 15_000 });
    const restockCard = page.locator("article").filter({ hasText: "Restock water" });
    await expect(restockCard.getByLabel("Retail Price", { exact: true })).toHaveValue("27.00");
    await expect(restockCard.getByLabel("Company Price", { exact: true })).toHaveValue("25.00");
    await expect(restockCard.getByLabel("Bulk Price", { exact: true })).toHaveValue("26.00");
    await expect(page.getByLabel("Purchase cost per pack")).toHaveValue("22.00");
    await expect(page.locator(".water-module-kpi")).toHaveCount(4);

    const overflow = await page.evaluate(() => ({
      html: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      body: document.body.scrollWidth - document.body.clientWidth,
      water: (() => {
        const page = document.querySelector(".water-module-page");
        return page ? page.scrollWidth - page.clientWidth : 0;
      })(),
    }));
    expect(overflow.html).toBeLessThanOrEqual(1);
    expect(overflow.body).toBeLessThanOrEqual(1);
    expect(overflow.water).toBeLessThanOrEqual(1);
    if ([320, 768, 1440].includes(width)) {
      await page.screenshot({ path: testInfo.outputPath(`water-${width}.png`), fullPage: true });
    }
  });
}

test("operational Water users cannot see internal cost or pricing controls", async ({ page }) => {
  const waterUser = { ...adminUser, id: 2, role: "water", email: "water@reebs.test" };
  const operationalDashboard = {
    ...waterDashboard,
    product: {
      ...waterDashboard.product,
      purchaseCost: undefined,
    },
    permissions: {
      canRecordSales: true,
      canManagePricing: false,
      canOverridePrice: false,
      canViewCost: false,
      canViewFinance: false,
    },
  };
  await installFixtures(page, waterUser, operationalDashboard);
  await page.goto("/stock");
  await expect(page.getByRole("heading", { level: 1, name: "Stock" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByLabel("Purchase cost per pack")).toHaveCount(0);
  await expect(page.getByText("Internal — never exposed to storefront customers.")).toHaveCount(0);
  // Payments is for owners and admins; staff record payments from Orders.
  await expect(page.locator(".water-sidebar .portal-sidebar__group-label")).toHaveText(["Operations"]);
  await expect(page.locator('.water-sidebar a[href="/payments"]')).toHaveCount(0);
  await expect(page.locator('.water-sidebar a[href="/settings"]')).toHaveCount(0);
  await expect(page.locator('.water-sidebar a[href="/reports"]')).toHaveCount(0);
  await expect(page.locator('.water-sidebar a[href="/activity"]')).toHaveCount(0);
  await page.goto("/payments");
  await expect(page.getByText("Payments are available to Water owners and admins.")).toBeVisible({ timeout: 15_000 });
  await page.goto("/settings");
  await expect(page.getByText("Water settings are managed by owners and admins.")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("#water-payments")).toHaveCount(0);
});

test("managers see a read-only sales ledger without sale or archive controls", async ({ page }) => {
  await installFixtures(page, { ...adminUser, role: "manager" }, {
    ...waterDashboard,
    sales: [{ id: 91, date: "2026-09-26", customerName: "Read-only customer", quantity: 1, unitPrice: 2700, totalAmount: 2700, paymentStatus: "paid", paymentMethod: "cash" }],
    permissions: { canRecordSales: false, canManagePricing: false, canOverridePrice: false, canViewCost: false, canViewFinance: false },
  });
  await page.goto("/orders");
  await expect(page.getByRole("searchbox", { name: "Search orders" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "New order", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Archive water order/ })).toHaveCount(0);
  await expect(page.locator('[aria-label^="Edit water order"]')).toHaveCount(0);
  await expect(page.getByRole("searchbox", { name: "Search orders" })).toBeVisible();
});

test("missing selling prices stay blank while an explicitly configured zero is retained", async ({ page }) => {
  await installFixtures(page, adminUser, {
    ...waterDashboard,
    product: { ...waterDashboard.product, pricing: {
      ...waterDashboard.product.pricing, retailPrice: null, companyPrice: 0, bulkPrice: null,
    } },
  });
  await page.goto("/stock");
  await expect(page.getByLabel("Retail Price", { exact: true }).first()).toHaveValue("");
  await expect(page.getByLabel("Company Price", { exact: true }).first()).toHaveValue("0.00");
  await expect(page.getByLabel("Bulk Price", { exact: true }).last()).toHaveValue("");
});

test("recorded zero-price Water orders can be edited without native form validation blocking save", async ({ page }) => {
  const mutations = [];
  await installFixtures(page, adminUser, { ...waterDashboard,
    sales: [{ id: 95, customerId: 1, customerName: "Zero price customer", quantity: 1, unitPrice: 0, standardUnitPrice: 0, totalAmount: 0, paymentMethod: "cash", paymentStatus: "paid", saleChannel: "retail", date: "2026-09-26" }],
  }, mutations);
  await page.goto("/orders");
  await page.getByRole("row", { name: "Edit water order 95", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Order #95", exact: true });
  await expect(dialog.getByLabel("Sale price", { exact: true })).toHaveValue("0.00");
  await dialog.getByRole("button", { name: "Save order", exact: true }).click();
  await expect.poll(() => mutations.length).toBe(1);
  expect(mutations[0]).toMatchObject({ action: "update_sale", saleId: 95 });
});

for (const [width, theme] of [[320, "dark"], [1440, "light"]] as const) {
  test(`Water collection dialog preserves retry safety and Faako controls at ${width}px`, async ({ page }, testInfo) => {
    const sale = { id: 97, productKey: "gwater-15pk", customerId: 1, customerName: "Collection customer",
      quantity: 2, unitPrice: 3000, totalAmount: 6000, collectedCents: 0, amountPaidCents: 0,
      applicationCount: 0, balanceDueCents: 6000, paymentMethod: "credit", paymentStatus: "unpaid",
      date: "2026-09-26", updatedAt: "2026-09-26T12:00:00.000Z" };
    let dashboard = { ...waterDashboard, sales: [sale], collections: [] };
    await installFixtures(page, adminUser, dashboard);
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: theme });
    const attempts: { key: string | undefined; body: Record<string, unknown> }[] = [];
    await page.route((url) => url.pathname.endsWith("/water"), async (route) => {
      const request = route.request();
      if (request.method() === "POST") {
        attempts.push({ key: request.headers()["idempotency-key"], body: request.postDataJSON() });
        if (attempts.length === 1) return route.fulfill({ status: 503, json: { error: "Temporary test failure" } });
        dashboard = { ...dashboard, sales: [{ ...sale, collectedCents: 2500, amountPaidCents: 2500,
          applicationCount: 1, balanceDueCents: 3500, paymentStatus: "partially_paid" }] };
      }
      return route.fulfill({ json: waterJson(request.url(), dashboard) });
    });
    await page.goto("/orders");
    // Money is recorded from the order window, never from a row button.
    await page.getByRole("row", { name: "Edit water order 97", exact: true }).click();
    await page.getByRole("dialog", { name: "Order #97" }).getByRole("button", { name: "Record payment", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Record payment · Order #97", exact: true });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("Amount received (GHS)", { exact: true }).fill("25.00");
    expect(await page.evaluate(() => Boolean(document.elementFromPoint(30, 200)?.closest('[aria-labelledby="water-receipt-title"]')))).toBe(true);
    await dialog.getByRole("button", { name: "Payment method", exact: true }).click();
    await page.getByRole("option", { name: "Mobile Money", exact: true }).click();
    await dialog.getByLabel("Transaction reference", { exact: true }).fill("TEST-COLLECTION-97");
    const date = dialog.getByRole("button", { name: "Payment date", exact: true });
    await date.click();
    await expect(page.getByRole("dialog", { name: "Payment date", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(date).toBeFocused();
    await injectAxe(page);
    await checkA11y(page, '[aria-labelledby="water-receipt-title"]', { detailedReport: true });
    await dialog.screenshot({ path: testInfo.outputPath(`water-collection-${theme}-${width}.png`) });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const submit = dialog.getByRole("button", { name: "Record payment", exact: true });
    await submit.click();
    await expect(dialog).toContainText("Temporary test failure");
    await submit.click();
    await expect(dialog).not.toBeVisible();
    expect(attempts).toHaveLength(2);
    expect(attempts[0].key).toMatch(/^[A-Za-z0-9-]{12,}$/);
    expect(attempts[1].key).toBe(attempts[0].key);
    expect(attempts[0].body).toMatchObject({ action: "record_collection", productKey: "gwater-15pk",
      amount: "25.00", method: "momo", transactionReference: "TEST-COLLECTION-97",
      allocations: [{ saleId: 97, amount: "25.00" }] });
  });
}

test("Water finance shows partial collections without counting them as extra revenue", async ({ page }) => {
  await installFixtures(page, adminUser, { ...waterDashboard,
    sales: [{ id: 96, customerName: "Partial customer", quantity: 2, unitPrice: 3000, totalAmount: 6000,
      amountPaidCents: 2500, collectedCents: 2500, applicationCount: 1, balanceDueCents: 3500,
      paymentMethod: "momo", paymentStatus: "partially_paid", date: "2026-09-26" }],
    collections: [{ applicationId: 1, saleId: 96, status: "PAID", applicationStatus: "APPLIED",
      amountCents: 2500, method: "Mobile Money", paidAt: "2026-09-26" }],
  });
  await page.goto("/");
  // A September order is outside This month, the default period.
  await expect(page.locator(".water-module-kpi").filter({ hasText: "Revenue" })).toContainText("0.00");
  await expect(page.locator(".water-module-kpi").filter({ hasText: "Revenue" })).not.toContainText("60.00");
  await showDashboardPeriod(page, "All time");
  const finance = page.locator(".water-module-finance-breakdown");
  await expect(page.locator(".water-module-kpi").filter({ hasText: "Collected" })).toContainText("25.00");
  await expect(finance.getByText("MoMo sales", { exact: true }).locator("..")).toContainText("35.00 pending");
  await expect(page.locator(".water-module-kpi").filter({ hasText: "Revenue" })).toContainText("60.00");
  await expect(page.locator(".water-module-kpi").filter({ hasText: "Outstanding" })).toContainText("35.00");
});


test("Authorized Water owner can open paid history and submit audited manual correction", async ({ page }) => {
  const sale = { id: 99, productKey: "gwater-15pk", customerId: 2, customerName: "Paid customer",
    quantity: 2, unitPrice: 3000, totalAmount: 6000, collectedCents: 6000, amountPaidCents: 6000,
    applicationCount: 1, balanceDueCents: 0, paymentMethod: "cash", paymentStatus: "paid",
    date: "2026-10-17", updatedAt: "2026-10-17T12:00:00.000Z" };
  const receipt = { id: 51, applicationId: 61, saleId: 99, productKey: "gwater-15pk",
    amountCents: 6000, cashReceivedCents: 6000, method: "Cash", source: "MANUAL",
    verificationStatus: "MANUAL", reference: "WATER-TEST-51", applicationStatus: "APPLIED",
    status: "PAID", paidAt: "2026-10-17T12:00:00.000Z" };
  const dashboard = { ...waterDashboard,
    permissions: { ...waterDashboard.permissions, canReconcilePayments: true },
    sales: [sale], collections: [receipt] };
  const mutations: Record<string, unknown>[] = [];
  await installFixtures(page, adminUser, dashboard, mutations);
  await page.goto("/orders");
  await page.getByRole("row", { name: "Edit water order 99" }).click();
  const order = page.getByRole("dialog", { name: "Order #99" });
  // Paid in full: the history is shown, and no new payment can be recorded.
  await expect(order.getByRole("region", { name: "Payments" })).toContainText("WATER-TEST-51");
  await expect(order.getByRole("button", { name: "Record payment", exact: true })).toHaveCount(0);
  await order.getByRole("button", { name: "Correct payment WATER-TEST-51" }).click();
  const dialog = page.getByRole("dialog", { name: "Correct payment WATER-TEST-51" });
  await expect(dialog).toBeVisible();
  const correction = dialog.getByRole("form", { name: "Correct recorded payment" });
  await correction.getByLabel("Corrected amount (GHS)").fill("40");
  await correction.getByLabel("Reason for correction").fill("Wrong amount entered on the original receipt.");
  await correction.getByRole("button", { name: "Save correction" }).click();
  await expect(dialog).not.toBeVisible();
  expect(mutations).toHaveLength(1);
  expect(mutations[0]).toMatchObject({ action: "correct_collection", saleId: 99, paymentId: 51,
    mode: "replace", amount: "40", reason: "Wrong amount entered on the original receipt." });
});

for (const [width, theme] of [[320, "dark"], [1440, "light"]] as const) {
  test(`one order records both products with a shared discount at ${width}px`, async ({ page }, testInfo) => {
    const mutations = [];
    const dashboard = {
      ...waterDashboard,
      productPricing: {
        "gwater-15pk": { currency: "GHS", retailPrice: 2700, bulkPrice: 2600, companyPrice: 2500, bulkThreshold: 10, discountLimitBps: 9999 },
        "sachet-water-30pk": { currency: "GHS", retailPrice: 1200, bulkPrice: 1100, companyPrice: 1000, bulkThreshold: 10, discountLimitBps: 9999 },
      },
    };
    await installFixtures(page, adminUser, dashboard, mutations);
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: theme });
    await page.goto("/sales");
    const form = page.locator("#water-sale");
    await expect(form.getByLabel("15pk Gwater quantity", { exact: true })).toBeVisible({ timeout: 30_000 });

    await form.getByRole("searchbox", { name: "Search or add customer name" }).fill("Mixed order buyer");
    await form.getByLabel("15pk Gwater quantity", { exact: true }).fill("2");
    await form.getByRole("button", { name: "Add product", exact: true }).click();
    await expect(form.getByRole("button", { name: "Add product", exact: true })).toHaveCount(0);
    await form.getByLabel("30pcs sachet water quantity", { exact: true }).fill("1");
    await expect(form.getByLabel("15pk Gwater line total")).toHaveText("GH₵54.00");
    await expect(form.getByLabel("30pcs sachet water line total")).toHaveText("GH₵12.00");
    await form.getByRole("button", { name: "Amount", exact: true }).click();
    await form.getByLabel("Discount amount (GHS)").fill("10");
    await expect(form.getByRole("button", { name: "Record GH₵56.00" })).toBeVisible();

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await injectAxe(page);
    await checkA11y(page, "#water-sale", { detailedReport: true });
    await form.screenshot({ path: testInfo.outputPath(`water-mixed-order-${width}-${theme}.png`) });

    await form.getByRole("button", { name: "Record GH₵56.00" }).click();
    await expect.poll(() => mutations.length).toBe(2);
    expect(mutations[0]).toMatchObject({ action: "create_customer", name: "Mixed order buyer" });
    expect(mutations[1]).toMatchObject({
      action: "create_order", customerId: 501, paymentMethod: "cash",
      lines: [
        { productKey: "gwater-15pk", quantity: 2, discountType: "amount", discountValue: "8.18" },
        { productKey: "sachet-water-30pk", quantity: 1, discountType: "amount", discountValue: "1.82" },
      ],
    });
  });
}

// One pay-later order, dated today, with a 15pk line (#71) and a sachet line (#72).
const mixedOrderDashboards = () => {
  const today = new Date();
  const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const line = (id, productKey, quantity, unitPrice) => ({
    id, orderId: 70, productKey, quantity, unitPrice, standardUnitPrice: unitPrice, totalAmount: quantity * unitPrice,
    unitCostAtSaleCents: 1000, customerId: 2, customerName: "Mixed buyer", saleChannel: "retail",
    paymentMethod: "credit", paymentStatus: "unpaid", amountPaidCents: 0, collectedCents: 0,
    balanceDueCents: quantity * unitPrice, applicationCount: 0, date, createdAt: `${date}T09:00:00Z`, updatedAt: `${date}T09:00:00Z`,
  });
  return {
    "gwater-15pk": { ...waterDashboard, sales: [line(71, "gwater-15pk", 1, 2700)] },
    "sachet-water-30pk": { ...waterDashboard, product: { ...waterDashboard.product, key: "sachet-water-30pk", name: "30pcs sachet water" },
      sales: [line(72, "sachet-water-30pk", 2, 1200)] },
  };
};

const routeMixedOrder = async (page, dashboards, mutations) => {
  await page.route((url) => url.pathname.endsWith("/water"), async (route) => {
    const request = route.request();
    const body = request.method() === "POST" ? request.postDataJSON() : null;
    if (body) mutations.push(body);
    const key = body?.productKey || new URL(request.url()).searchParams.get("productKey") || "gwater-15pk";
    return route.fulfill({ json: waterJson(request.url(), dashboards[key], dashboards) });
  });
};

for (const [width, theme] of [[320, "dark"], [1440, "light"]] as const) {
  test(`a mixed order is one order with a row per product, and line edits go to that product at ${width}px`, async ({ page }, testInfo) => {
    const dashboards = mixedOrderDashboards();
    const mutations: Record<string, unknown>[] = [];
    await installFixtures(page);
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: theme });
    await routeMixedOrder(page, dashboards, mutations);

    await page.goto("/");
    const orders = page.locator(".water-module-kpi").filter({ hasText: "Orders" });
    await expect(orders.locator("strong")).toHaveText("1", { timeout: 30_000 });
    await expect(page.locator(".water-dashboard-orders li")).toHaveCount(1);
    await expect(page.locator(".water-dashboard-orders li")).toContainText("1 × 15pk Gwater, 2 × 30pcs sachet water");
    await expect(page.locator(".water-module-kpi").filter({ hasText: "Revenue" })).toContainText("51.00");
    await expect(page.getByRole("button", { name: "Select Water product", exact: true })).toHaveCount(0);

    await page.goto("/orders");
    const card = page.locator("#water-orders");
    await expect(card.getByRole("row", { name: "Water order 70, 2 products", exact: true })).toContainText("GH₵51.00");
    await expect(card.getByRole("row", { name: "Edit 15pk Gwater in water order 70", exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await injectAxe(page);
    await checkA11y(page, "#water-orders", { detailedReport: true });
    await card.screenshot({ path: testInfo.outputPath(`water-mixed-order-row-${width}-${theme}.png`) });

    await card.getByRole("row", { name: "Edit 30pcs sachet water in water order 70", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Order #70" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("This order has 2 products.", { exact: false })).toBeVisible();
    await expect(dialog.getByRole("searchbox")).toBeDisabled();
    await dialog.getByLabel("Qty", { exact: true }).fill("3");
    await dialog.getByRole("button", { name: "Save order", exact: true }).click();
    await expect.poll(() => mutations.length).toBe(1);
    expect(mutations[0]).toMatchObject({ action: "update_sale", saleId: 72, productKey: "sachet-water-30pk", quantity: "3" });
  });
}

for (const [width, theme] of [[320, "dark"], [1440, "light"]] as const) {
  test(`one payment covers both products of a mixed order and keeps the rest as consented credit at ${width}px`, async ({ page }, testInfo) => {
    const mutations: Record<string, unknown>[] = [];
    await installFixtures(page);
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: theme });
    await routeMixedOrder(page, mixedOrderDashboards(), mutations);
    await page.goto("/orders");
    await page.getByRole("row", { name: "Edit 15pk Gwater in water order 70", exact: true }).click({ timeout: 30_000 });
    await page.getByRole("dialog", { name: "Order #70" }).getByRole("button", { name: "Record payment", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Record payment · Order #70", exact: true });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("Amount received (GHS)").fill("60");
    await expect(dialog.getByLabel("Amount for Order #70 · 15pk Gwater")).toHaveValue("27.00");
    await expect(dialog.getByLabel("Amount for Order #70 · 30pcs sachet water")).toHaveValue("24.00");
    await expect(dialog.getByRole("status")).toHaveText("GH₵51.00 allocated of GH₵60.00 received");
    const record = dialog.getByRole("button", { name: "Record payment", exact: true });
    await expect(record).toBeDisabled();
    await dialog.getByLabel(/^Keep .* as customer credit$/).check();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await injectAxe(page);
    await checkA11y(page, "#water-receipt-title", { detailedReport: true });
    await checkA11y(page, ".water-receipt-lines", { detailedReport: true });
    await dialog.screenshot({ path: testInfo.outputPath(`water-receipt-${width}-${theme}.png`) });

    await dialog.getByLabel("Amount for Order #70 · 30pcs sachet water").fill("30");
    await expect(dialog.getByText("is allocated more than its balance")).toBeVisible();
    await expect(record).toBeDisabled();
    await dialog.getByLabel("Amount for Order #70 · 30pcs sachet water").fill("24");
    // Changing an allocation clears consent to keep the remainder.
    await expect(dialog.getByLabel(/^Keep .* as customer credit$/)).not.toBeChecked();
    await dialog.getByLabel(/^Keep .* as customer credit$/).check();
    await record.click();
    await expect.poll(() => mutations.length).toBe(1);
    expect(mutations[0]).toMatchObject({
      action: "record_collection", amount: "60", method: "cash", retainCustomerCredit: true, productKey: "gwater-15pk",
      allocations: [{ saleId: 71, amount: "27.00" }, { saleId: 72, amount: "24.00" }],
    });
    await expect(dialog).not.toBeVisible();
  });
}

test("an unpaid pay-later order past its due date is overdue; one not yet due and a legacy order are not", async ({ page }) => {
  const day = (offset) => {
    const value = new Date();
    value.setUTCDate(value.getUTCDate() + offset);
    return value.toISOString().slice(0, 10);
  };
  const order = (id, dueDate, date) => ({
    id, orderId: id, productKey: "gwater-15pk", quantity: 1, unitPrice: 2700, standardUnitPrice: 2700, totalAmount: 2700,
    unitCostAtSaleCents: 1000, customerId: 2, customerName: `Buyer ${id}`, saleChannel: "retail", paymentMethod: "credit",
    paymentStatus: "unpaid", amountPaidCents: 0, collectedCents: 0, balanceDueCents: 2700, applicationCount: 0,
    dueDate, date, createdAt: `${date}T09:00:00Z`, updatedAt: `${date}T09:00:00Z`,
  });
  await installFixtures(page, adminUser, { ...waterDashboard, sales: [
    order(81, day(-1), day(-15)), order(82, day(5), day(-9)), order(83, null, day(-40)),
  ] });
  await page.goto("/orders");
  const card = page.locator("#water-orders");
  await expect(card.getByRole("row", { name: "Edit water order 81" })).toContainText("Overdue · due", { timeout: 30_000 });
  await expect(card.getByRole("row", { name: "Edit water order 82" })).toContainText("Due ");
  await expect(card.getByRole("row", { name: "Edit water order 82" })).not.toContainText("Overdue");
  await expect(card.getByRole("row", { name: "Edit water order 83" })).not.toContainText("Due ");
  await card.getByRole("button", { name: "Overdue", exact: true }).click();
  await expect(card.getByRole("row", { name: /^Edit water order/ })).toHaveCount(1);
  await expect(card.getByRole("row", { name: "Edit water order 81" })).toBeVisible();
  await page.goto("/");
  await expect(page.locator(".water-module-kpi").filter({ hasText: "Orders" })).toContainText("1 overdue");
  await expect(page.getByText("Overdue balance", { exact: true }).locator("..").locator("dd")).toHaveText("GH₵27.00 · 1 order");
});

test("an owner moves a payment to another order of the same customer with a reason", async ({ page }, testInfo) => {
  const line = (id, productKey, totalAmount, paid) => ({
    id, orderId: id, productKey, quantity: 1, unitPrice: totalAmount, standardUnitPrice: totalAmount, totalAmount,
    unitCostAtSaleCents: 1000, customerId: 2, customerName: "Moved buyer", saleChannel: "retail", paymentMethod: "credit",
    paymentStatus: paid ? "paid" : "unpaid", amountPaidCents: paid ? totalAmount : 0, collectedCents: paid ? totalAmount : 0,
    balanceDueCents: paid ? 0 : totalAmount, applicationCount: paid ? 1 : 0,
    date: `2026-10-${id - 80}`, createdAt: `2026-10-${id - 80}T09:00:00Z`, updatedAt: `2026-10-${id - 80}T09:00:00Z`,
  });
  const receipt = { id: 51, applicationId: 61, saleId: 99, productKey: "gwater-15pk", customerId: 2,
    amountCents: 6000, receiptAmountCents: 6000, cashReceivedCents: 6000, method: "Cash", source: "MANUAL",
    verificationStatus: "MANUAL", reference: "WATER-TEST-51", applicationStatus: "APPLIED", status: "PAID",
    paidAt: "2026-10-19T12:00:00.000Z" };
  const permissions = { ...waterDashboard.permissions, canReconcilePayments: true };
  const dashboards = {
    "gwater-15pk": { ...waterDashboard, permissions, sales: [line(99, "gwater-15pk", 6000, true), line(91, "gwater-15pk", 6000, false)], collections: [receipt] },
    "sachet-water-30pk": { ...waterDashboard, permissions, product: { ...waterDashboard.product, key: "sachet-water-30pk", name: "30pcs sachet water" },
      sales: [line(95, "sachet-water-30pk", 2400, false)], collections: [] },
  };
  const mutations: Record<string, unknown>[] = [];
  await installFixtures(page, adminUser);
  await page.setViewportSize({ width: 320, height: 900 });
  await page.emulateMedia({ colorScheme: "dark" });
  await routeMixedOrder(page, dashboards, mutations);
  await page.goto("/orders");
  await page.getByRole("row", { name: "Edit water order 99" }).click({ timeout: 30_000 });
  await page.getByRole("dialog", { name: "Order #99" }).getByRole("button", { name: "Move payment WATER-TEST-51" }).click();
  const dialog = page.getByRole("dialog", { name: "Move payment WATER-TEST-51", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("The receipt itself does not change")).toBeVisible();
  // Oldest first: both open orders of this customer, across products, and the order it pays now.
  await expect(dialog.locator(".water-receipt-lines li")).toHaveCount(3);
  await expect(dialog.getByLabel("Amount for Order #99 · 15pk Gwater")).toHaveValue("60.00");
  const move = dialog.getByRole("button", { name: "Move payment", exact: true });
  await expect(move).toBeDisabled();
  await expect(dialog.getByText("Change at least one line to move this payment.")).toBeVisible();

  await dialog.getByRole("checkbox", { name: /Order #99/ }).uncheck();
  // Moving all of it to credit would take the receipt out of cash received.
  await expect(dialog.getByText("Keep at least part of this payment on an order. To refund it, use Correct payment.")).toBeVisible();
  await expect(move).toBeDisabled();
  await dialog.getByRole("checkbox", { name: /Order #91/ }).check();
  await expect(dialog.getByLabel("Amount for Order #91 · 15pk Gwater")).toHaveValue("60.00");
  await expect(dialog.getByRole("status").filter({ hasText: "allocated" })).toHaveText("GH₵60.00 allocated of GH₵60.00 received");
  await expect(move).toBeDisabled();
  await dialog.getByLabel("Reason for moving this payment").fill("Recorded against the wrong order.");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await injectAxe(page);
  await checkA11y(page, ".water-receipt-lines", { detailedReport: true });
  await dialog.screenshot({ path: testInfo.outputPath("water-move-payment-320-dark.png") });
  await move.click();
  await expect.poll(() => mutations.length).toBe(1);
  expect(mutations[0]).toMatchObject({
    action: "reallocate_payment", paymentId: 51, reason: "Recorded against the wrong order.", retainCustomerCredit: false,
    allocations: [{ saleId: 91, amount: "60.00" }],
  });
  await expect(dialog).not.toBeVisible();
});
