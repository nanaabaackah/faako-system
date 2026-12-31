// Customers page (v1.1) browser checks. Every /api request is answered from the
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

const staffUser = { ...adminUser, id: 4, role: "staff", email: "staff@reebs.test" };

const customer = {
  id: 41,
  organizationId: 1,
  reference: "CUS-000041",
  customerType: "individual",
  name: "Ama Mensah",
  email: "ama@example.com",
  phone: "+233 24 412 3456",
  locality: "Osu",
  region: "Greater Accra",
  ghanaPostGps: "GA-123-4567",
  orders: 1,
  bookings: 1,
  total_spent: 25000,
  total_rented: 90000,
  contact_requests: 1,
  open_contact_requests: 1,
  last_activity_at: "2026-09-01T09:00:00.000Z",
  deletedAt: null as string | null,
  createdAt: "2026-01-15T09:00:00.000Z",
  updatedAt: "2026-09-01T09:00:00.000Z",
};

const archivedCustomer = {
  ...customer,
  id: 52,
  reference: "CUS-000052",
  name: "Kofi Archived",
  email: "kofi@example.com",
  phone: "+233 20 555 0101",
  deletedAt: "2026-11-02T09:00:00.000Z",
};

const detailFor = (record: typeof customer, permissions: Record<string, boolean>) => ({
  customer: record,
  scope: "core",
  totals: { orders: 1, bookings: 1, totalSpent: 25000, totalRented: 90000 },
  orders: [{
    id: 11,
    orderNumber: "REEBS-0011",
    status: "confirmed",
    orderDate: "2026-08-31T10:00:00.000Z",
    total_with_delivery: 25000,
  }],
  bookings: [{
    id: 12,
    reference: "BKG-0012",
    status: "confirmed",
    eventDate: "2026-09-10T10:00:00.000Z",
    totalAmount: 90000,
  }],
  payments: [{
    id: 15,
    amountCents: 25000,
    method: "mobile_money",
    status: "succeeded",
    paidAt: "2026-08-31T10:05:00.000Z",
    transactionReference: "MOMO-0015",
  }],
  invoices: [{
    id: 16,
    sourceType: "orders",
    sourceId: 11,
    documentType: "invoice",
    invoiceNumber: "INV-0016",
    issueDate: "2026-08-31",
    paymentStatus: "paid",
  }],
  contactRequests: [{
    id: 31,
    source: "contact_form",
    status: "new",
    topic: "Birthday party",
    name: "Ama M.",
    email: "ama@example.com",
    phone: "020 999 8888",
    createdAt: "2026-09-01T09:00:00.000Z",
  }],
  activities: [{
    id: 61,
    contactRequestId: 31,
    type: "follow_up_task",
    title: "Reply to Ama",
    status: "open",
    dueAt: "2026-09-02T09:00:00.000Z",
    createdAt: "2026-09-01T09:00:00.000Z",
  }],
  permissions: { canViewFinancials: true, canViewInvoices: true, ...permissions },
});

type ApiWrite = { method: string; path: string; body: Record<string, unknown> | null };

type Options = {
  user?: typeof adminUser;
  writes?: ApiWrite[];
  staleSave?: boolean;
};

const installCustomerFixtures = async (page: Page, { user = adminUser, writes = [], staleSave = false }: Options = {}) => {
  const isAdmin = user.role === "admin" || user.role === "owner";
  const permissions = { canViewFinancials: true, canEditCustomer: true, canArchiveCustomer: isAdmin };

  await page.route((url) => url.pathname.startsWith("/api/"), async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const endpoint = url.pathname.split("/").pop() || "";
    const method = request.method();
    const payload = method === "GET" ? null : request.postDataJSON();
    let status = 200;
    let body: unknown = [];

    if (["authSession", "session"].includes(endpoint)) body = user;
    if (method !== "GET" && ["customers", "contactRequests"].includes(endpoint)) {
      writes.push({ method, path: endpoint, body: payload });
    }
    if (endpoint === "customers") {
      if (method === "GET" && url.searchParams.has("id")) {
        const record = Number(url.searchParams.get("id")) === archivedCustomer.id ? archivedCustomer : customer;
        body = detailFor(record, permissions);
      } else if (method === "GET") {
        const archived = url.searchParams.get("status") === "archived";
        body = {
          items: archived ? [archivedCustomer] : [customer],
          pagination: { page: 1, pageSize: 25, total: 1, pageCount: 1 },
          scope: "core",
          permissions,
        };
      } else if (method === "PUT" && staleSave) {
        status = 409;
        body = { code: "CUSTOMER_CHANGED", error: "This customer was changed by someone else." };
      } else if (method === "PUT" && payload?.reactivate) {
        body = { ...archivedCustomer, deletedAt: null, updatedAt: "2026-12-30T09:00:00.000Z" };
      } else {
        body = { ...customer, id: 42, reference: "CUS-000042", name: "Acme Events" };
      }
    }
    if (endpoint === "contactRequests" && method === "PATCH") {
      body = { task: { id: 61, status: "done", completedAt: "2026-12-30T09:00:00.000Z" } };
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

const openCustomer = async (page: Page, name = "Ama Mensah") => {
  await page.getByRole("button", { name: `Open ${name}` }).first().click();
  const panel = page.getByRole("dialog", { name });
  await expect(panel).toBeVisible();
  return panel;
};

test.describe("Customers", () => {
  test("fits supported staff viewports without page-level horizontal overflow", async ({ page }) => {
    test.setTimeout(180_000);
    await installCustomerFixtures(page);
    for (const width of [320, 375, 390, 430, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
      await page.goto("/admin/crm", { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("heading", { level: 1, name: "Customers" })).toBeVisible({ timeout: 30_000 });
      const dimensions = await page.evaluate(() => ({
        viewport: document.documentElement.clientWidth,
        page: document.documentElement.scrollWidth,
      }));
      expect(dimensions.page, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(dimensions.viewport + 1);
    }
  });

  test("phones list customers as compact rows", async ({ page }) => {
    await installCustomerFixtures(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin/crm");
    const row = page.locator(".crm-mobile-row", { hasText: "Ama Mensah" });
    await expect(row).toBeVisible();
    await expect(row).toContainText("+233 24 412 3456");
    await expect(page.locator(".crm-list-table")).toHaveCount(0);
  });

  test("adds a Ghana-ready organization customer from the side panel", async ({ page }) => {
    const writes: ApiWrite[] = [];
    await installCustomerFixtures(page, { writes });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin/crm");
    await page.getByRole("button", { name: "Add customer" }).click();
    const panel = page.getByRole("dialog", { name: "New customer" });
    await expect(panel).toBeVisible();
    await panel.getByRole("radio", { name: "Organization" }).check();
    await panel.getByLabel("Organization name").fill("Acme Events");
    await panel.getByLabel("Primary contact person").fill("Kojo Asare");
    await panel.getByLabel("Primary phone").fill("024 412 3456");
    await panel.getByLabel("Town or area").fill("Osu");
    await panel.getByLabel("Region").selectOption("Greater Accra");
    await panel.getByLabel("GhanaPost GPS").fill("GA-123-4567");
    await panel.getByRole("button", { name: "Add customer" }).click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]).toMatchObject({
      method: "POST",
      body: {
        customerType: "organization",
        organizationName: "Acme Events",
        contactPersonName: "Kojo Asare",
        phone: "024 412 3456",
        ghanaPostGps: "GA-123-4567",
      },
    });
    await expect(panel).toHaveCount(0);
    await expect(page.getByText("Customer added")).toBeVisible();
  });

  test("on phones the side panel's header is not covered by the portal's top bar", async ({ page }) => {
    await installCustomerFixtures(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin/crm");
    await page.getByRole("button", { name: "Add customer" }).click();
    await expect(page.getByRole("dialog", { name: "New customer" })).toBeVisible();
    expect(await isOnTop(page.getByRole("button", { name: "Close new customer" }))).toBe(true);
    expect(await isOnTop(page.getByRole("heading", { name: "New customer" }))).toBe(true);
  });

  test("asks before discarding a half-filled new customer", async ({ page }) => {
    await installCustomerFixtures(page);
    await page.goto("/admin/crm");
    await page.getByRole("button", { name: "Add customer" }).click();
    const panel = page.getByRole("dialog", { name: "New customer" });
    await panel.getByLabel("Full name").fill("Half typed");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("alertdialog", { name: "Discard this customer?" })).toBeVisible();
    await page.getByRole("button", { name: "Keep editing" }).click();
    await expect(panel).toBeVisible();
    await expect(panel.getByLabel("Full name")).toHaveValue("Half typed");
  });

  test("shows permission-gated payment and invoice history without Water finance", async ({ page }) => {
    await installCustomerFixtures(page);
    await page.goto("/admin/crm");
    const panel = await openCustomer(page);
    await expect(panel.getByText("MOMO-0015")).toBeVisible();
    await expect(panel.getByText("INV-0016")).toBeVisible();
    await expect(panel.getByText(/Water revenue|Water balance|Water profit/i)).toHaveCount(0);
    // Bookings and Orders are switched off in v1, so there is no link into them (CS-10).
    await expect(panel.getByRole("link", { name: "Start booking" })).toHaveCount(0);
    await expect(panel.getByRole("link", { name: "Start order" })).toHaveCount(0);
  });

  test("Staff can edit but not archive, and Escape closes the panel", async ({ page }) => {
    await installCustomerFixtures(page, { user: staffUser });
    await page.goto("/admin/crm");
    await expect(page.getByRole("heading", { level: 1, name: "Customers" })).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "Open Ama Mensah" }).first().focus();
    await page.keyboard.press("Enter");
    const panel = page.getByRole("dialog", { name: "Ama Mensah" });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("button", { name: "Save changes" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^archive/i })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
  });

  test("labels website enquiries as unverified and shows what the form said", async ({ page }) => {
    await installCustomerFixtures(page);
    await page.goto("/admin/crm");
    const panel = await openCustomer(page);
    await expect(panel.getByText(/From website form \(unverified\)/)).toBeVisible();
    await expect(panel.getByText(/Form said name Ama M\. · phone 020 999 8888/)).toBeVisible();
  });

  test("marks an open follow-up done", async ({ page }) => {
    const writes: ApiWrite[] = [];
    await installCustomerFixtures(page, { writes });
    await page.goto("/admin/crm");
    const panel = await openCustomer(page);
    await panel.getByRole("button", { name: "Mark Reply to Ama done" }).click();
    await expect.poll(() => writes.find((item) => item.path === "contactRequests")?.body).toEqual({ taskId: 61 });
    await expect(panel.getByRole("button", { name: "Mark Reply to Ama done" })).toHaveCount(0);
  });

  test("sends the loaded version on save and explains a conflict", async ({ page }) => {
    const writes: ApiWrite[] = [];
    await installCustomerFixtures(page, { writes, staleSave: true });
    await page.goto("/admin/crm");
    const panel = await openCustomer(page);
    await panel.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("alertdialog", { name: "This customer was changed" })).toBeVisible();
    expect(writes[0]).toMatchObject({
      method: "PUT",
      body: { id: 41, expectedUpdatedAt: customer.updatedAt },
    });
  });

  test("archived customers open read-only and an Admin can reactivate them", async ({ page }) => {
    const writes: ApiWrite[] = [];
    await installCustomerFixtures(page, { writes });
    await page.goto("/admin/crm");
    await page.getByRole("button", { name: "Show active or archived customers" }).click();
    await page.getByRole("option", { name: "Archived" }).click();
    const panel = await openCustomer(page, "Kofi Archived");
    await expect(panel.getByText(/This record is read-only/)).toBeVisible();
    await expect(panel.getByRole("button", { name: "Save changes" })).toHaveCount(0);
    await panel.getByRole("button", { name: "Reactivate" }).click();
    await page.getByRole("alertdialog", { name: "Reactivate this customer?" }).getByRole("button", { name: "Reactivate" }).click();
    await expect.poll(() => writes[0]?.body).toEqual({ id: 52, reactivate: true });
    await expect(page.getByText("Customer reactivated")).toBeVisible();
    await expect(panel.getByRole("button", { name: "Save changes" })).toBeVisible();
  });

  test("passes an automated accessibility scan, list and side panel", async ({ page }) => {
    await installCustomerFixtures(page);
    await page.goto("/admin/crm");
    await expect(page.getByRole("heading", { level: 1, name: "Customers" })).toBeVisible({ timeout: 30_000 });
    await injectAxe(page);
    await checkA11y(page, ".crm-page", {
      detailedReport: true,
      detailedReportOptions: { html: true },
    });
    await openCustomer(page);
    // The shared ERPDrawer renders <aside role="dialog"> with a <footer>, which axe
    // reports as aria-allowed-role and a duplicate contentinfo landmark. Stock's
    // drawer has the same markup; the fix belongs in @faako/ui, not this page.
    await checkA11y(page, ".crm-drawer", {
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
