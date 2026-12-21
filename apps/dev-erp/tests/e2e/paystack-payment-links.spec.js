import { expect, test } from "@playwright/test";

// This spec is commonly run on its own during payment acceptance. Allow the
// first Vite module compilation to complete on a cold worker.
test.describe.configure({ timeout: 60_000 });

const admin = { id: 1, userId: 1, organizationId: 1, fullName: "Admin User", email: "admin@example.com", roleName: "Admin", role: { name: "Admin", permissions: null } };
const reference = "DEV-" + "a".repeat(64);

async function mockFinance(page, { enabled = true, dark = false } = {}) {
  const writes = [];
  const cancels = [];
  let links = [];
  let verifyAttempts = 0;
  await page.addInitScript(({ admin, dark }) => {
    localStorage.setItem("user", JSON.stringify(admin));
    localStorage.setItem("theme", dark ? "dark" : "light");
  }, { admin, dark });
  await page.route("**/api/**", async route => {
    const req = route.request();
    const { pathname } = new URL(req.url());
    // The glob also matches Vite source modules under /src/api/. Only mock HTTP API requests.
    if (!pathname.startsWith("/api/")) return route.continue();
    const reply = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (pathname === "/api/auth/session") return reply({ user: admin, csrfToken: "csrf-token" });
    if (pathname === "/api/organizations") return reply([{ id: 1, name: "Faako", slug: "faako" }]);
    if (pathname === "/api/accounting/entries") return reply({ entries: [], faakoStatus: "ok" });
    if (pathname === "/api/accounting/paystack-links") {
      if (req.method() === "GET") return reply({ enabled, links, hasMore: false, nextBefore: null });
      const body = req.postDataJSON();
      writes.push({ body, key: req.headers()["idempotency-key"] });
      const link = { reference, type: "STANDALONE", status: "PENDING", currency: "GHS", amountPesewas: 1250, checkoutUrl: "https://checkout.paystack.com/example", customerName: body.customerName, description: body.description, receiptEmailStatus: "NOT_SENT", createdAt: "2026-12-09T10:00:00Z" };
      links = [link];
      return reply(link);
    }
    if (pathname === "/api/invoice-payments/paystack/" + reference + "/reconcile") {
      verifyAttempts++;
      if (verifyAttempts === 1) return reply({ error: "Unable to verify payment." }, 503);
      links = links.map(link => ({ ...link, status: "SETTLED", checkoutUrl: null, lastProviderStatus: "success" }));
      return reply({ settled: true });
    }
    if (pathname === "/api/invoice-payments/paystack/" + reference + "/cancel") {
      cancels.push(req.method());
      if (cancels.length === 1) return reply({ error: "A payment on this link may still be in progress. Try again shortly." }, 409);
      links = links.map(link => ({ ...link, status: "CANCELLED", checkoutUrl: null, lastProviderStatus: "abandoned" }));
      return reply(links[0]);
    }
    if (pathname === "/api/invoice-payments/paystack/" + reference + "/refund") return reply({ processed: false, providerStatus: "pending" });
    return reply({ notifications: [], unreadCount: 0 });
  });
  writes.cancels = cancels;
  return writes;
}

test("payment links use top-right expandable toast and retain correct states on mobile dark mode", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const writes = await mockFinance(page, { dark: true });
  await page.goto("/finance/payments", { waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(/\/finance\/payments(?:\?.*)?$/);
  const panel = page.getByRole("region", { name: "Payment links" });
  await expect(panel).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await panel.getByRole("button", { name: "Create link" }).click();
  await panel.getByLabel("Customer name").fill("Test customer");
  await panel.getByLabel("Customer email").fill("customer@example.invalid");
  await panel.getByLabel("Description").fill("Test consultation");
  await panel.getByLabel("Amount (GHS)").fill("12.50");
  await panel.getByRole("button", { name: "Generate payment link" }).click();
  const viewport = page.locator(".ui-toast-viewport--twe");
  const createdToast = viewport.locator(".ui-toast--success").filter({ hasText: "Payment link ready." });
  await expect(createdToast).toBeVisible();
  await expect(viewport).toHaveCSS("top", "16px");
  await expect(viewport).toHaveCSS("right", "16px");
  expect(await viewport.evaluate(el => el.getBoundingClientRect().right)).toBeLessThanOrEqual(390);
  await expect(panel.getByText("Awaiting payment", { exact: true })).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0].key).toMatch(/^[a-z0-9-]{36}$/i);
  expect(writes[0].body.organizationId).toBe(1);
  // Let the first toast expire so its removal cannot move the error toast
  // during the subsequent pointer interaction.
  await expect(createdToast).toHaveCount(0);
  await panel.getByRole("button", { name: "Verify payment" }).click();
  const error = viewport.locator(".ui-toast--error").filter({ hasText: "Unable to verify payment." });
  await expect(error).toContainText("Unable to verify payment.");
  await expect(error).toHaveAttribute("data-expanded", "true");
  const capsule = await error.locator(".ui-toast__capsule").boundingBox();
  const context = await error.locator(".ui-toast__copy").boundingBox();
  expect(context.y).toBeGreaterThanOrEqual(capsule.y + capsule.height - 1);
  await expect(panel.getByText("Awaiting payment", { exact: true })).toBeVisible();
  const dismissButton = error.getByRole("button", { name: "Dismiss notification" });
  await expect(dismissButton.locator("svg")).toHaveCSS("pointer-events", "none");
  // Verify a real pointer interaction on the icon's centre, not a
  // synthetic dispatch or forced click that could hide a broken hit target.
  await dismissButton.scrollIntoViewIfNeeded();
  expect(await dismissButton.evaluate(button => {
    const bounds = button.getBoundingClientRect();
    return document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2) === button;
  })).toBe(true);
  await dismissButton.click();
  await expect(error).toHaveCount(0);
  await panel.getByRole("button", { name: "Verify payment" }).click();
  await expect(panel.getByText("Paid", { exact: true })).toBeVisible();
  await expect(viewport.locator(".ui-toast--success")).toContainText("Payment confirmed.");
  await panel.getByText("More actions", { exact: true }).click();
  await panel.getByRole("button", { name: "Reconcile refund" }).click();
  await panel.getByLabel("Paystack refund ID").fill("123");
  await panel.getByRole("button", { name: "Verify refund" }).click();
  await expect(viewport.locator(".ui-toast--info")).toContainText("Refund not yet processed");
  await expect(panel.getByText("Paid", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  expect(writes).toHaveLength(1);
});

test("disabled Paystack configuration does not expose payment actions on desktop", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const writes = await mockFinance(page, { enabled: false });
  const response = page.waitForResponse(r => new URL(r.url()).pathname === "/api/accounting/paystack-links");
  await page.goto("/finance/payments", { waitUntil: "domcontentloaded" });
  expect((await response).ok()).toBe(true);
  await expect(page).toHaveURL(/\/finance\/payments(?:\?.*)?$/);
  await expect(page.getByRole("region", { name: "Payment links" })).toHaveCount(0);
  expect(writes).toHaveLength(0);
});

test("an unpaid payment link can be cancelled only after confirmation and a provider check", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const writes = await mockFinance(page);
  await page.goto("/finance/payments", { waitUntil: "domcontentloaded" });
  const panel = page.getByRole("region", { name: "Payment links" });
  await panel.getByRole("button", { name: "Create link" }).click();
  await panel.getByLabel("Customer name").fill("Test customer");
  await panel.getByLabel("Customer email").fill("customer@example.invalid");
  await panel.getByLabel("Description").fill("Test consultation");
  await panel.getByLabel("Amount (GHS)").fill("12.50");
  await panel.getByRole("button", { name: "Generate payment link" }).click();
  await expect(panel.getByText("Awaiting payment", { exact: true })).toBeVisible();
  await panel.getByText("More actions", { exact: true }).click();
  const cancel = panel.getByRole("button", { name: "Cancel link" });

  const dialog = page.getByRole("alertdialog", { name: "Cancel payment link?" });
  await cancel.click();
  await expect(dialog).toContainText("a paid link is never cancelled");
  await dialog.getByRole("button", { name: "Keep link" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(panel.getByText("Awaiting payment", { exact: true })).toBeVisible();
  expect(writes.cancels).toHaveLength(0);

  await cancel.click();
  await dialog.getByRole("button", { name: "Cancel link" }).click();
  const viewport = page.locator(".ui-toast-viewport--twe");
  await expect(viewport.locator(".ui-toast--error")).toContainText("may still be in progress");
  await expect(panel.getByText("Awaiting payment", { exact: true })).toBeVisible();

  await cancel.click();
  await dialog.getByRole("button", { name: "Cancel link" }).click();
  await expect(panel.getByText("Cancelled", { exact: true })).toBeVisible();
  await expect(viewport.locator(".ui-toast--success")).toContainText("Payment link cancelled.");
  await expect(panel.getByRole("button", { name: "Cancel link" })).toHaveCount(0);
  await expect(panel.getByRole("link", { name: "Open link" })).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Verify payment" })).toHaveCount(0);
  expect(writes.cancels).toEqual(["POST", "POST"]);
  expect(writes).toHaveLength(1);
});

test("a verified payment that could not be posted is flagged for review with retry and refund paths", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(admin => localStorage.setItem("user", JSON.stringify(admin)), admin);
  let link = { reference, type: "STANDALONE", status: "PENDING", currency: "GHS", amountPesewas: 1250, checkoutUrl: "https://checkout.paystack.com/example", customerName: "Test customer", description: "Test consultation", receiptEmailStatus: "NOT_SENT", createdAt: "2026-12-09T10:00:00Z" };
  const reason = "Posting this payment would overpay the request.";
  await page.route("**/api/**", async route => {
    const { pathname } = new URL(route.request().url());
    if (!pathname.startsWith("/api/")) return route.continue();
    const reply = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (pathname === "/api/auth/session") return reply({ user: admin, csrfToken: "csrf-token" });
    if (pathname === "/api/organizations") return reply([{ id: 1, name: "Faako", slug: "faako" }]);
    if (pathname === "/api/accounting/entries") return reply({ entries: [], faakoStatus: "ok" });
    if (pathname === "/api/accounting/paystack-links") return reply({ enabled: true, links: [link], hasMore: false, nextBefore: null });
    if (pathname === "/api/invoice-payments/paystack/" + reference + "/reconcile") {
      link = { ...link, status: "NEEDS_REVIEW", checkoutUrl: null, lastProviderStatus: "success", reviewReason: reason, reviewRequiredAt: "2026-12-20T10:00:00Z" };
      return reply({ settled: false, needsReview: true, reason });
    }
    return reply({ notifications: [], unreadCount: 0 });
  });
  await page.goto("/finance/payments", { waitUntil: "domcontentloaded" });
  const panel = page.getByRole("region", { name: "Payment links" });
  await panel.getByRole("button", { name: "Verify payment" }).click();
  const viewport = page.locator(".ui-toast-viewport--twe");
  await expect(viewport.locator(".ui-toast--error")).toContainText("could not be posted");
  await expect(panel.getByText("Paid, needs review", { exact: true })).toBeVisible();
  await expect(panel.getByRole("note")).toContainText(reason);
  await expect(panel.getByRole("button", { name: "Retry posting" })).toBeVisible();
  await expect(panel.getByRole("link", { name: "Open link" })).toHaveCount(0);
  await panel.getByText("More actions", { exact: true }).click();
  await expect(panel.getByRole("button", { name: "Reconcile refund" })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Cancel link" })).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Attach to invoice" })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("a receipt that may have failed can be resent, with a warning once it could repeat", async ({ page }) => {
  await page.addInitScript(user => localStorage.setItem("user", JSON.stringify(user)), admin);
  const sends = [];
  let link = { reference, type: "STANDALONE", status: "SETTLED", currency: "GHS", amountPesewas: 1250, customerName: "Test customer", description: "Test consultation", receiptEmailStatus: "REVIEW", receiptResend: "MAY_DUPLICATE", createdAt: "2026-12-09T10:00:00Z" };
  await page.route("**/api/**", async route => {
    const { pathname } = new URL(route.request().url());
    if (!pathname.startsWith("/api/")) return route.continue();
    const reply = body => route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
    if (pathname === "/api/auth/session") return reply({ user: admin, csrfToken: "csrf-token" });
    if (pathname === "/api/organizations") return reply([{ id: 1, name: "Faako", slug: "faako" }]);
    if (pathname === "/api/accounting/entries") return reply({ entries: [], faakoStatus: "ok" });
    if (pathname === "/api/accounting/paystack-links") return reply({ enabled: true, links: [link], hasMore: false, nextBefore: null });
    if (pathname.endsWith("/receipt")) {
      sends.push(route.request().postDataJSON());
      link = { ...link, receiptEmailStatus: "SENT", receiptResend: null };
      return reply({ status: "SENT", resent: true });
    }
    return reply({ notifications: [], unreadCount: 0 });
  });
  await page.goto("/finance/payments", { waitUntil: "domcontentloaded" });
  const panel = page.getByRole("region", { name: "Payment links" });
  await panel.getByText("More actions", { exact: true }).click();
  await panel.getByRole("button", { name: "Resend receipt" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Send this receipt again?" });
  await dialog.getByRole("button", { name: "Go back" }).click();
  expect(sends).toEqual([]);
  await panel.getByRole("button", { name: "Resend receipt" }).click();
  await dialog.getByRole("button", { name: "Send again" }).click();
  await expect(panel.getByText("Receipt sent", { exact: true })).toBeVisible();
  expect(sends).toEqual([{ resend: true, acceptDuplicate: true }]);
});
