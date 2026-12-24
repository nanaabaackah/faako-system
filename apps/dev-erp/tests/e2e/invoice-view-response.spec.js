import { expect, test } from "@playwright/test";

const token = "a".repeat(64);
const base = {
  id: 5, invoiceNumber: "QUO-5", currency: "GHS", issueDate: "2026-12-18", dueDate: "2026-12-30",
  clientName: "Client", clientAddress: null, notes: null, subtotal: 100, taxRate: 0, taxAmount: 0, discount: 0, total: 100,
  paidAmount: 0, balanceDue: 100, organizationName: "By Nana", respondedAt: null, viewTokenExpiresAt: "2026-12-31T00:00:00Z",
  lineItems: [{ id: 1, description: "Consultation", quantity: 1, unitPrice: 100, amount: 100 }],
};

async function mockInvoice(page, status) {
  const responses = [];
  await page.route("**/api/**", async route => {
    const req = route.request();
    const { pathname } = new URL(req.url());
    if (!pathname.startsWith("/api/")) return route.continue();
    const reply = (body, code = 200) => route.fulfill({ status: code, contentType: "application/json", body: JSON.stringify(body) });
    if (pathname === `/api/invoices/view/${token}`) return reply({ invoice: { ...base, status } });
    if (pathname.startsWith(`/api/invoices/view/${token}/`)) {
      responses.push(pathname.split("/").pop());
      return reply({ message: "Quotation accepted. Thank you!" });
    }
    return reply({});
  });
  return responses;
}

test("a client can accept a quotation from its link", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const responses = await mockInvoice(page, "QUOTATION");
  await page.goto(`/invoice/view/${token}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Awaiting your response", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Accept quotation" }).click();
  await expect(page.getByText(/your quotation has been accepted/i)).toBeVisible();
  await expect(page.getByRole("button", { name: "Decline quotation" })).toHaveCount(0);
  expect(responses).toEqual(["accept"]);
});

for (const status of ["SENT", "OVERDUE"]) {
  test(`an issued ${status.toLowerCase()} invoice offers no accept or decline actions`, async ({ page }) => {
    const responses = await mockInvoice(page, status);
    await page.goto(`/invoice/view/${token}`, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "QUO-5" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Accept quotation" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Decline quotation" })).toHaveCount(0);
    if (status === "SENT") await expect(page.getByText("Awaiting payment", { exact: true })).toBeVisible();
    expect(responses).toEqual([]);
  });
}

async function mockPayable(page, { onlinePayment, pay }) {
  const calls = [];
  let invoice = { ...base, status: "SENT", total: 1500, subtotal: 1500, creditedAmount: 300, paidAmount: 1000, balanceDue: 200, onlinePayment };
  await page.route("**/api/**", async route => {
    const req = route.request();
    const { pathname } = new URL(req.url());
    if (!pathname.startsWith("/api/")) return route.continue();
    const reply = (body, code = 200) => route.fulfill({ status: code, contentType: "application/json", body: JSON.stringify(body) });
    if (pathname === `/api/invoices/view/${token}`) return reply({ invoice });
    if (pathname === `/api/invoices/view/${token}/pay`) {
      calls.push([req.method(), req.postData()]);
      const [body, code] = pay(calls.length);
      if (body.paid) invoice = { ...invoice, status: "PAID", paidAmount: 1200, balanceDue: 0, onlinePayment: { state: "unavailable", amount: null } };
      return reply(body, code);
    }
    return reply({});
  });
  return calls;
}

test("a client sees credits and pays the balance on Paystack from a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("https://checkout.paystack.com/**", route => route.fulfill({ contentType: "text/html", body: "<h1>Paystack checkout</h1>" }));
  const calls = await mockPayable(page, {
    onlinePayment: { state: "available", amount: 200 },
    pay: attempt => attempt === 1 ? [{ error: "Your payment page is being prepared. Please try again in a moment." }, 409] : [{ checkoutUrl: "https://checkout.paystack.com/example", amount: 200 }, 200],
  });
  await page.goto(`/invoice/view/${token}`, { waitUntil: "domcontentloaded" });
  await expect(page.locator(".invoice-view-totals__row").filter({ hasText: "Credit" })).toContainText("300");
  const payButton = page.getByRole("button", { name: /^Pay .*200.* now$/ });
  await payButton.click();
  await expect(page.getByRole("alert")).toContainText("being prepared");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await payButton.click();
  await expect(page.getByRole("heading", { name: "Paystack checkout" })).toBeVisible();
  expect(calls).toEqual([["POST", null], ["POST", null]]);
});

test("a payment already received is shown as paid instead of opening checkout", async ({ page }) => {
  await mockPayable(page, { onlinePayment: { state: "available", amount: 200 }, pay: () => [{ paid: true }, 200] });
  await page.goto(`/invoice/view/${token}`, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /^Pay / }).click();
  await expect(page.getByText("Your payment has been received. Thank you!")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Pay / })).toHaveCount(0);
});

test("no pay button while a payment is being confirmed", async ({ page }) => {
  await mockPayable(page, { onlinePayment: { state: "confirming", amount: null }, pay: () => [{}, 500] });
  await page.goto(`/invoice/view/${token}`, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("status").filter({ hasText: "being confirmed" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Pay / })).toHaveCount(0);
});
