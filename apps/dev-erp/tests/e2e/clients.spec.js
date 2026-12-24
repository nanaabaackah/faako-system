import { expect, test } from "@playwright/test";

test.describe.configure({ timeout: 60_000 });
const user = { id: 1, userId: 1, organizationId: 1, fullName: "Test User", email: "user@example.invalid", roleName: "Admin", role: { name: "Admin", permissions: null } };
const client = { id: 7, name: "Acme Studio", contactName: "Test Contact", email: "office@acme.invalid", phone: null, address: "1 Test Street\nAccra", notes: null, archivedAt: null, balances: [{ currency: "GHS", invoiced: 1500, paid: 500, outstanding: 1000 }, { currency: "CAD", invoiced: 80, paid: 0, outstanding: 80 }] };
const group = { name: "acme studio", emails: ["office@acme.invalid", "ama@acme.invalid"], needsReview: true, matchingClient: { id: 7, name: "Acme Studio" }, sameEmailClients: [], records: [
  { type: "invoice", id: 41, name: "acme studio", label: "INV-41", email: "office@acme.invalid" },
  { type: "project", id: 9, name: "acme studio", label: "Website", email: null },
] };

async function mockApi(page, calls) {
  await page.addInitScript((value) => localStorage.setItem("user", JSON.stringify(value)), user);
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (!pathname.startsWith("/api/")) return route.continue();
    const reply = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (request.method() !== "GET") calls.push([request.method(), pathname, request.postDataJSON()]);
    if (pathname === "/api/auth/session") return reply({ user, csrfToken: "csrf-token" });
    if (pathname === "/api/organizations") return reply([{ id: 1, name: "Faako", slug: "faako" }]);
    if (pathname === "/api/clients/suggestions") return reply({ groups: calls.some(([, path]) => path.endsWith("/links")) ? [] : [group] });
    if (pathname === "/api/clients/7/links") return reply({ linked: request.postDataJSON().links.length });
    if (pathname === "/api/clients/7") return reply({ client, balances: client.balances, records: {
      project: [{ id: 9, title: "Website", status: "IN_PROGRESS", date: null }],
      invoice: [{ id: 41, title: "INV-41", status: "SENT", date: "2026-12-01T00:00:00.000Z", currency: "GHS", total: 1500, paidAmount: 500, balanceDue: 1000 }],
      proposal: [], payment: [], appointment: [],
    } });
    if (pathname === "/api/clients") return request.method() === "POST" ? reply({ client: { ...client, id: 7 }, linked: 0 }, 201) : reply({ clients: [client] });
    if (pathname === "/api/projects") return request.method() === "POST" ? reply({ id: 1, ...request.postDataJSON() }, 201) : reply({ projects: [] });
    return reply({ counts: {}, notifications: [], invoices: [], projects: [], unreadCount: 0, links: [], payments: [], creditNotes: [] });
  });
}

for (const [device, size] of [["desktop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844 }]]) {
  test(`a client shows what they owe, per currency, and their records (${device})`, async ({ page }, testInfo) => {
    await page.setViewportSize(size);
    await mockApi(page, []);
    await page.goto("/clients", { waitUntil: "domcontentloaded" });
    await expect(page.getByText("GHS 1,000.00 + CAD 80.00")).toBeVisible();
    await page.getByRole("link", { name: /Acme Studio/ }).click();
    await expect(page.getByRole("heading", { name: "Acme Studio" })).toBeVisible();
    await expect(page.getByRole("link", { name: /INV-41/ })).toHaveAttribute("href", "/finance/invoices?invoiceId=41");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.waitForTimeout(400);
    await page.screenshot({ path: testInfo.outputPath(`client-${device}.png`), fullPage: true });
  });
}

test("records are linked only after a person confirms, and can be left out", async ({ page }, testInfo) => {
  const calls = [];
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page, calls);
  await page.goto("/clients/match", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("More than one email address")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("client-match.png") });
  await page.getByText("Project: Website").click();
  await page.getByRole("button", { name: "Link 1 record" }).click();
  await expect(page.getByText("Every record with a client name is linked.")).toBeVisible();
  expect(calls).toContainEqual(["POST", "/api/clients/7/links", { links: [{ type: "invoice", id: 41 }] }]);
});

test("choosing a client on an invoice fills in their details", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page, []);
  await page.goto("/finance/invoices", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /create invoice|new invoice/i }).first().click();
  const form = page.getByRole("dialog");
  await form.getByRole("button", { name: "Client record" }).click();
  await page.getByRole("option", { name: "Acme Studio" }).click();
  await expect(form.getByLabel("Client name")).toHaveValue("Acme Studio");
  await expect(form.getByLabel("Client email")).toHaveValue("office@acme.invalid");
});
