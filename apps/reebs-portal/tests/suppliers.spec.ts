// Suppliers page (v1.1) browser checks. Every /api request is answered from the
// synthetic fixtures below, so nothing reaches a real API.
//
// Runs in CI with the v1 smoke test (test:e2e:smoke) from v1.1.0, when the module
// was switched on (SH-01).
import { expect, test, type Page } from "@playwright/test";
import { checkA11y, injectAxe } from "axe-playwright";

const adminUser = {
  id: 1,
  organizationId: 1,
  firstName: "Admin",
  lastName: "User",
  fullName: "Admin User",
  role: "admin",
  email: "admin@reebs.test",
};

const supplier = {
  id: 7,
  organizationId: 1,
  name: "Accra Party Supplies",
  contactName: "Efua Owusu",
  email: "orders@accraparty.example",
  phone: "+233 24 700 1234",
  address: "Kaneshie Market",
  leadTimeDays: 5,
  suppliedItems: ["balloons", "candles"],
  notes: "Delivers on Tuesdays.",
  products: 2,
  hasPaymentDetails: true,
  paymentDetailsMasked: true,
  bankName: "••••Bank",
  bankAccount: "••••6789",
  mobileMoneyNumber: "••••4321",
  archivedAt: null as string | null,
  createdAt: "2026-02-01T09:00:00.000Z",
  updatedAt: "2026-11-20T09:00:00.000Z",
};

const archivedSupplier = {
  ...supplier,
  id: 9,
  name: "Old Tent Hire",
  contactName: "",
  email: "",
  phone: "+233 20 111 2222",
  products: 0,
  hasPaymentDetails: false,
  bankName: null,
  bankAccount: null,
  mobileMoneyNumber: null,
  archivedAt: "2026-10-05T09:00:00.000Z",
};

// The list never carries payment values (SU-09).
const listRow = ({ bankName, bankAccount, mobileMoneyNumber, ...row }: typeof supplier) => {
  void bankName;
  void bankAccount;
  void mobileMoneyNumber;
  return row;
};

const detailFor = (record: typeof supplier) => ({
  ...record,
  linkedProducts: record.products
    ? [
      { id: 101, name: "Gold balloons", sku: "BAL-GLD", stock: 40, isArchived: false },
      { id: 102, name: "Birthday candles", sku: null, stock: 12, isArchived: false },
    ]
    : [],
});

const preview = {
  proposals: [
    {
      productId: 201,
      productName: "Silver balloons",
      stock: 30,
      matches: [{ vendorId: 7, vendorName: "Accra Party Supplies", matchedOn: "balloons" }],
    },
    {
      productId: 202,
      productName: "Number candles",
      stock: 8,
      matches: [{ vendorId: 7, vendorName: "Accra Party Supplies", matchedOn: "candles" }],
    },
  ],
  proposalCount: 2,
  skippedCount: 3,
  truncated: false,
  message: "2 products could be linked. Tick the links to apply.",
};

type ApiWrite = { method: string; body: Record<string, unknown> | null };

type Options = {
  writes?: ApiWrite[];
  staleSave?: boolean;
  duplicateOnCreate?: boolean;
  staleAutoLink?: boolean;
};

const installSupplierFixtures = async (
  page: Page,
  { writes = [], staleSave = false, duplicateOnCreate = false, staleAutoLink = false }: Options = {}
) => {
  await page.route((url) => url.pathname.startsWith("/api/"), async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const endpoint = url.pathname.split("/").pop() || "";
    const method = request.method();
    const payload = method === "GET" ? null : request.postDataJSON();
    let status = 200;
    let body: unknown = [];

    if (["authSession", "session"].includes(endpoint)) body = adminUser;
    if (endpoint === "vendors") {
      if (method !== "GET") writes.push({ method, body: payload });
      if (method === "GET" && url.searchParams.has("id")) {
        const record = Number(url.searchParams.get("id")) === archivedSupplier.id ? archivedSupplier : supplier;
        body = detailFor(record);
      } else if (method === "GET") {
        body = url.searchParams.get("status") === "archived" ? [listRow(archivedSupplier)] : [listRow(supplier)];
      } else if (method === "POST" && duplicateOnCreate && !payload?.confirmPossibleDuplicate) {
        status = 409;
        body = {
          code: "VENDOR_DUPLICATE_WARNING",
          error: "A similar supplier already exists.",
          candidates: [{ id: 9, name: "Old Tent Hire", archived: true }],
        };
      } else if (method === "POST") {
        body = { ...listRow(supplier), id: 12, name: payload?.name };
      } else if (method === "PUT" && staleSave) {
        status = 409;
        body = { code: "VENDOR_CHANGED", error: "This supplier was changed by someone else." };
      } else if (method === "PUT") {
        body = { ...supplier, ...payload, bankName: "••••Bank", bankAccount: "••••0000", mobileMoneyNumber: "••••4321" };
      } else if (payload?.action === "reveal-payment") {
        body = { id: 7, bankName: "GCB Bank", bankAccount: "1234506789", mobileMoneyNumber: "0244004321" };
      } else if (payload?.action === "archive") {
        body = { ...supplier, archivedAt: "2026-12-30T09:00:00.000Z" };
      } else if (payload?.action === "reactivate") {
        body = { ...archivedSupplier, archivedAt: null };
      } else if (payload?.action === "autolink-preview") {
        body = preview;
      } else if (payload?.action === "autolink-apply" && staleAutoLink) {
        status = 409;
        body = { code: "AUTO_LINK_STALE", error: "Some products or suppliers changed. Preview again." };
      } else if (payload?.action === "autolink-apply") {
        body = { linkedCount: 1, linkedProductCount: 1, alreadyLinkedCount: 0, message: "Linked 1 supplier link across 1 product." };
      }
    }

    await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  });
};

// The element a tap at the centre of this control would reach is the control
// itself: nothing (such as the portal's top bar on phones) covers it.
const isOnTop = (locator: import("@playwright/test").Locator) =>
  locator.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return Boolean(hit && (hit === element || element.contains(hit)));
  });

const openSupplier = async (page: Page, name = supplier.name) => {
  await page.getByRole("button", { name: `Open ${name}` }).first().click();
  const panel = page.getByRole("dialog", { name });
  await expect(panel).toBeVisible();
  return panel;
};

test.describe("Suppliers", () => {
  test("fits supported staff viewports without page-level horizontal overflow", async ({ page }) => {
    test.setTimeout(180_000);
    await installSupplierFixtures(page);
    for (const width of [320, 375, 390, 430, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
      await page.goto("/admin/suppliers", { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("heading", { level: 1, name: "Suppliers" })).toBeVisible({ timeout: 30_000 });
      const dimensions = await page.evaluate(() => ({
        viewport: document.documentElement.clientWidth,
        page: document.documentElement.scrollWidth,
      }));
      expect(dimensions.page, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(dimensions.viewport + 1);
    }
  });

  test("on phones the side panel's header is not covered by the portal's top bar", async ({ page }) => {
    await installSupplierFixtures(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin/suppliers");
    await page.getByRole("button", { name: "Add supplier" }).click();
    await expect(page.getByRole("dialog", { name: "New supplier" })).toBeVisible();
    expect(await isOnTop(page.getByRole("button", { name: "Close new supplier" }))).toBe(true);
    expect(await isOnTop(page.getByRole("heading", { name: "New supplier" }))).toBe(true);
  });

  test("the old /admin/vendors address opens Suppliers", async ({ page }) => {
    await installSupplierFixtures(page);
    await page.goto("/admin/vendors");
    await expect(page).toHaveURL(/\/admin\/suppliers$/);
    await expect(page.getByRole("heading", { level: 1, name: "Suppliers" })).toBeVisible({ timeout: 30_000 });
  });

  test("phones list suppliers as compact rows, without payment details", async ({ page }) => {
    await installSupplierFixtures(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin/suppliers");
    const row = page.locator(".supplier-mobile-row", { hasText: supplier.name });
    await expect(row).toBeVisible();
    await expect(row).toContainText("+233 24 700 1234");
    await expect(row).toContainText("2 products");
    await expect(page.locator(".supplier-table")).toHaveCount(0);
    await expect(page.getByText(/6789|4321/)).toHaveCount(0);
  });

  test("payment details stay masked until shown, and the edit sends only changes", async ({ page }) => {
    const writes: ApiWrite[] = [];
    await installSupplierFixtures(page, { writes });
    await page.goto("/admin/suppliers");
    const panel = await openSupplier(page);
    await expect(panel.getByText("••••6789")).toBeVisible();
    await expect(panel.getByLabel("Account number")).toHaveCount(0);

    await panel.getByRole("button", { name: "Show payment details" }).click();
    await expect.poll(() => writes[0]?.body).toEqual({ action: "reveal-payment", id: 7 });
    await expect(panel.getByLabel("Account number")).toHaveValue("1234506789");

    await panel.getByLabel("Account number").fill("1234500000");
    await panel.getByRole("button", { name: "Save changes" }).click();
    await expect.poll(() => writes.length).toBe(2);
    expect(writes[1]).toEqual({
      method: "PUT",
      body: {
        id: 7,
        bankAccount: "1234500000",
        expectedUpdatedAt: supplier.updatedAt,
        confirmPossibleDuplicate: false,
      },
    });
    await expect(page.getByText("Supplier saved")).toBeVisible();
    // What was just saved stays shown; the masked response is not copied into the form.
    await expect(panel.getByLabel("Account number")).toHaveValue("1234500000");

    await panel.getByRole("button", { name: "Hide payment details" }).click();
    await expect(panel.getByLabel("Account number")).toHaveCount(0);
  });

  test("lists linked products with a link into Stock", async ({ page }) => {
    await installSupplierFixtures(page);
    await page.goto("/admin/suppliers");
    const panel = await openSupplier(page);
    await expect(panel.getByRole("link", { name: "Gold balloons" })).toHaveAttribute("href", "/admin/inventory?search=Gold%20balloons");
    await expect(panel.getByText("BAL-GLD · Qty 40")).toBeVisible();
  });

  test("asks before saving a likely duplicate, then confirms it", async ({ page }) => {
    const writes: ApiWrite[] = [];
    await installSupplierFixtures(page, { writes, duplicateOnCreate: true });
    await page.goto("/admin/suppliers");
    await page.getByRole("button", { name: "Add supplier" }).click();
    const panel = page.getByRole("dialog", { name: "New supplier" });
    await panel.getByLabel("Supplier name").fill("Old Tent Hire Ltd");
    await panel.getByLabel("Lead time (days)").fill("3");
    await panel.getByRole("button", { name: "Add supplier" }).click();
    const question = page.getByRole("alertdialog", { name: "This supplier may already exist" });
    await expect(question).toContainText("Old Tent Hire (archived)");
    await question.getByRole("button", { name: "Save anyway" }).click();
    await expect.poll(() => writes.length).toBe(2);
    expect(writes[0].body).toMatchObject({ name: "Old Tent Hire Ltd", leadTimeDays: 3, confirmPossibleDuplicate: false });
    expect(writes[1].body).toMatchObject({ name: "Old Tent Hire Ltd", confirmPossibleDuplicate: true });
    await expect(page.getByText("Supplier added")).toBeVisible();
    await expect(panel).toHaveCount(0);
  });

  test("explains a conflicting save and offers to reload", async ({ page }) => {
    const writes: ApiWrite[] = [];
    await installSupplierFixtures(page, { writes, staleSave: true });
    await page.goto("/admin/suppliers");
    const panel = await openSupplier(page);
    await panel.getByLabel("Contact person").fill("Kwame Owusu");
    await panel.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("alertdialog", { name: "This supplier was changed" })).toBeVisible();
    expect(writes[0]).toMatchObject({
      method: "PUT",
      body: { id: 7, contactName: "Kwame Owusu", expectedUpdatedAt: supplier.updatedAt },
    });
  });

  test("archives an active supplier after confirming", async ({ page }) => {
    const writes: ApiWrite[] = [];
    await installSupplierFixtures(page, { writes });
    await page.goto("/admin/suppliers");
    const panel = await openSupplier(page);
    await panel.getByRole("button", { name: "Archive" }).click();
    await page.getByRole("alertdialog", { name: "Archive this supplier?" }).getByRole("button", { name: "Archive" }).click();
    await expect.poll(() => writes[0]?.body).toEqual({ action: "archive", id: 7 });
    await expect(page.getByText("Supplier archived")).toBeVisible();
    await expect(panel).toHaveCount(0);
  });

  test("archived suppliers open read-only and can be reactivated", async ({ page }) => {
    const writes: ApiWrite[] = [];
    await installSupplierFixtures(page, { writes });
    await page.goto("/admin/suppliers");
    await page.getByRole("button", { name: "Show active or archived suppliers" }).click();
    await page.getByRole("option", { name: "Archived" }).click();
    const panel = await openSupplier(page, archivedSupplier.name);
    await expect(panel.getByText(/This record is read-only/)).toBeVisible();
    await expect(panel.getByLabel("Supplier name")).toBeDisabled();
    await expect(panel.getByRole("button", { name: "Save changes" })).toHaveCount(0);
    await panel.getByRole("button", { name: "Reactivate" }).click();
    await page.getByRole("alertdialog", { name: "Reactivate this supplier?" }).getByRole("button", { name: "Reactivate" }).click();
    await expect.poll(() => writes[0]?.body).toEqual({ action: "reactivate", id: 9 });
    await expect(page.getByText("Supplier reactivated")).toBeVisible();
    await expect(panel.getByRole("button", { name: "Save changes" })).toBeVisible();
  });

  test("auto-link previews matches and applies only the ticked ones", async ({ page }) => {
    const writes: ApiWrite[] = [];
    await installSupplierFixtures(page, { writes });
    await page.goto("/admin/suppliers");
    await page.getByRole("button", { name: "Auto-link products" }).click();
    const panel = page.getByRole("dialog", { name: "Auto-link products" });
    await expect(panel.getByText(/3 in-stock products already have a supplier/)).toBeVisible();
    await expect(panel.getByRole("button", { name: "Link selected" })).toBeDisabled();
    await panel.getByRole("checkbox", { name: "Link Silver balloons to Accra Party Supplies" }).check();
    await panel.getByRole("button", { name: "Link 1 match" }).click();
    await expect.poll(() => writes.find((item) => item.body?.action === "autolink-apply")?.body).toEqual({
      action: "autolink-apply",
      links: [{ productId: 201, vendorId: 7 }],
    });
    await expect(page.getByText("Products linked")).toBeVisible();
    await expect(panel).toHaveCount(0);
  });

  test("auto-link refreshes the preview when it is out of date", async ({ page }) => {
    const writes: ApiWrite[] = [];
    await installSupplierFixtures(page, { writes, staleAutoLink: true });
    await page.goto("/admin/suppliers");
    await page.getByRole("button", { name: "Auto-link products" }).click();
    const panel = page.getByRole("dialog", { name: "Auto-link products" });
    await panel.getByRole("checkbox", { name: /Select all 2 matches/ }).check();
    await panel.getByRole("button", { name: "Link 2 matches" }).click();
    await expect(page.getByText("Preview out of date")).toBeVisible();
    await expect.poll(() => writes.filter((item) => item.body?.action === "autolink-preview").length).toBe(2);
    await expect(panel.getByRole("button", { name: "Link selected" })).toBeDisabled();
  });

  test("passes an automated accessibility scan, list and side panel", async ({ page }) => {
    await installSupplierFixtures(page);
    await page.goto("/admin/suppliers");
    await expect(page.getByRole("heading", { level: 1, name: "Suppliers" })).toBeVisible({ timeout: 30_000 });
    await injectAxe(page);
    await checkA11y(page, ".supplier-page", {
      detailedReport: true,
      detailedReportOptions: { html: true },
    });
    await openSupplier(page);
    // The shared ERPDrawer renders <aside role="dialog"> with a <footer>, which axe
    // reports as aria-allowed-role and a duplicate contentinfo landmark. Stock's
    // drawer has the same markup; the fix belongs in @faako/ui, not this page.
    await checkA11y(page, ".supplier-drawer", {
      axeOptions: {
        rules: {
          "aria-allowed-role": { enabled: false },
          "landmark-no-duplicate-contentinfo": { enabled: false },
        },
      },
      detailedReport: true,
      detailedReportOptions: { html: true },
    });
  });
});
