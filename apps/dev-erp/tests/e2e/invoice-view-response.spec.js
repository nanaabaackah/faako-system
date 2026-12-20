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
