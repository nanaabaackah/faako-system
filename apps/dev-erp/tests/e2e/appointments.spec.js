import { expect, test } from "@playwright/test";

test.describe.configure({ timeout: 60_000 });
const admin = { id: 1, userId: 1, organizationId: 1, fullName: "Admin User", email: "admin@example.com", roleName: "Admin", role: { name: "Admin", permissions: null } };
const SIZES = [[390, 844], [820, 1180], [1440, 900]];
const weekdayHours = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, startMinute: 540, endMinute: 1080 }));

const expectNoSidewaysScroll = async (page) => {
  const { scroll, client } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(scroll).toBeLessThanOrEqual(client);
};
const json = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

const slotsFor = (from, taken = []) => ({
  timezone: "Africa/Accra", from, today: "2027-01-11",
  providers: [{ id: 5, name: "Ama Mensah" }, { id: 6, name: "Kofi Boateng" }],
  days: Array.from({ length: 7 }, (_, index) => {
    const date = new Date(`${from}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + index);
    const key = date.toISOString().slice(0, 10);
    const open = ![0, 6].includes(date.getUTCDay());
    return { date: key, holidays: [], slots: open ? Array.from({ length: 17 }, (_, slot) => 540 + slot * 30).filter((minute) => !taken.includes(`${key}/${minute}`)).map((minute) => {
      const startAt = new Date(date.getTime() + minute * 60_000);
      return { minute, startAt: startAt.toISOString(), endAt: new Date(startAt.getTime() + 3_600_000).toISOString() };
    }) : [] };
  }),
});

async function mockPublic(page, { conflictFirst = false } = {}) {
  const requests = { slots: [], bookings: [] };
  const taken = [];
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith("/api/")) return route.continue();
    if (url.pathname === "/api/public/booking-settings/faako") return json(route, { organizationName: "Faako", organizationSlug: "faako", timezone: "Africa/Accra" });
    if (url.pathname === "/api/public/booking-slots/faako") {
      requests.slots.push(Object.fromEntries(url.searchParams));
      return json(route, slotsFor(url.searchParams.get("from") || "2027-01-11", taken));
    }
    if (url.pathname === "/api/public/bookings/faako" && route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      requests.bookings.push(body);
      if (conflictFirst && requests.bookings.length === 1) {
        taken.push("2027-01-11/600");
        return json(route, { error: "That appointment time is no longer available." }, 409);
      }
      return json(route, { id: 1, title: "Appointment", startAt: body.startAt, endAt: body.endAt, meetingPlatform: body.meetingPlatform, provider: { id: 5, name: "Ama Mensah" } }, 201);
    }
    return json(route, {});
  });
  return requests;
}

for (const [width, height] of SIZES) {
  test(`clients choose a provider and a free time at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    const requests = await mockPublic(page);
    await page.goto("/book/faako", { waitUntil: "domcontentloaded" });
    await expect(page.getByText("Times are in Africa/Accra")).toBeVisible();
    await expect(page.getByRole("button", { name: "Confirm appointment" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Earlier" })).toBeDisabled();
    await page.getByRole("button", { name: /12 Jan/ }).click();
    await page.getByRole("button", { name: "10:00" }).click();
    await page.getByLabel("Name").fill("Demo Client");
    await page.getByLabel("Email").fill("client@example.invalid");
    await expectNoSidewaysScroll(page);
    await page.screenshot({ path: testInfo.outputPath(`public-booking-${width}.png`), fullPage: true });
    await page.getByLabel("Who would you like to meet?").click();
    await page.getByRole("option", { name: "Ama Mensah" }).click();
    // Changing the provider reloads the times, so the earlier choice is dropped.
    await expect(page.getByRole("button", { name: "Confirm appointment" })).toBeDisabled();
    await page.getByRole("button", { name: "10:00" }).click();
    await page.getByRole("button", { name: "Confirm appointment" }).click();
    await expect(page.getByRole("heading", { name: "Appointment confirmed" })).toBeVisible();
    await expect(page.getByText(/12 Jan.*10:00 \(Africa\/Accra\)/)).toBeVisible();
    await expect(page.getByText("With Ama Mensah")).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`public-confirmed-${width}.png`) });
    expect(requests.bookings).toHaveLength(1);
    expect(requests.bookings[0]).toMatchObject({ providerId: 5, startAt: "2027-01-12T10:00:00.000Z", endAt: "2027-01-12T11:00:00.000Z", durationMinutes: 60 });
  });
}

test("a time taken meanwhile is explained and removed, and later weeks load", async ({ page }) => {
  const requests = await mockPublic(page, { conflictFirst: true });
  await page.goto("/book/faako", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "10:00" }).click();
  await page.getByLabel("Name").fill("Demo Client");
  await page.getByLabel("Email").fill("client@example.invalid");
  await page.getByRole("button", { name: "Confirm appointment" }).click();
  await expect(page.getByRole("alert")).toHaveText("That appointment time is no longer available.");
  await expect(page.getByRole("button", { name: "10:00" })).toHaveCount(0);
  await expect(page.getByLabel("Name")).toHaveValue("Demo Client");
  await page.getByRole("button", { name: "Later" }).click();
  await expect(page.getByRole("button", { name: /18 Jan/ })).toBeVisible();
  expect(requests.slots.at(-1).from).toBe("2027-01-18");
});

async function mockStaff(page) {
  const writes = [];
  let settings = { organizationSlug: "faako", timezone: "Africa/Accra", remindersEnabled: false };
  let providers = [{ id: 5, userId: 1, name: "Ama Mensah", isActive: true, isBookable: true, hours: weekdayHours, timeOff: [] }];
  const start = new Date(Date.now() + 2 * 86_400_000);
  const bookings = [
    { id: 1, title: "Website review", attendeeName: "First Client", attendeeEmail: "first@example.invalid", provider: { id: 5, name: "Ama Mensah" } },
    { id: 2, title: "Older appointment", attendeeName: "Second Client", attendeeEmail: "second@example.invalid", provider: null },
  ].map((row, index) => ({ ...row, startAt: new Date(start.getTime() + index * 3_600_000).toISOString(), endAt: new Date(start.getTime() + (index + 1) * 3_600_000).toISOString(), status: "CONFIRMED", source: "MANUAL", meetingPlatform: "ZOOM", meetingLink: "", meetingLinkDeliveryStatus: "NOT_SENT" }));
  await page.addInitScript((user) => localStorage.setItem("user", JSON.stringify(user)), admin);
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (!pathname.startsWith("/api/")) return route.continue();
    if (pathname === "/api/auth/session") return json(route, { user: admin, csrfToken: "csrf-token" });
    const method = request.method();
    if (method !== "GET") writes.push([method, pathname, request.postDataJSON()]);
    if (pathname === "/api/bookings/provider-options") return json(route, { providers: providers.filter((item) => item.isActive).map(({ id, name }) => ({ id, name })) });
    if (pathname === "/api/bookings/providers") {
      if (method === "POST") providers = [...providers, { id: 6, userId: 2, name: "Kofi Boateng", isActive: true, isBookable: true, hours: weekdayHours, timeOff: [] }];
      return json(route, { timezone: settings.timezone, providers, availableUsers: providers.length > 1 ? [] : [{ id: 2, name: "Kofi Boateng" }] });
    }
    if (pathname === "/api/bookings/providers/5") {
      providers = providers.map((item) => (item.id === 5 ? { ...item, ...request.postDataJSON() } : item));
      return json(route, providers[0]);
    }
    if (pathname === "/api/bookings/settings") {
      if (method === "POST") settings = { ...settings, ...request.postDataJSON() };
      return json(route, settings);
    }
    if (pathname === "/api/bookings") return json(route, bookings);
    if (pathname === "/api/bookings/2") return json(route, { ...bookings[1], provider: { id: 5, name: "Ama Mensah" } });
    return json(route, { notifications: [], unreadCount: 0, counts: {} });
  });
  return writes;
}

for (const [width, height] of SIZES) {
  test(`admins manage providers and assign appointments at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    const writes = await mockStaff(page);
    await page.goto("/bookings", { waitUntil: "domcontentloaded" });
    await expect(page.getByText("Not assigned", { exact: true })).toBeVisible();
    await expectNoSidewaysScroll(page);
    const card = await page.locator("#bookings-records").boundingBox();
    const filter = await page.getByPlaceholder("Search appointments").boundingBox();
    expect(filter.x + filter.width).toBeLessThan(card.x + card.width);
    await page.screenshot({ path: testInfo.outputPath(`appointments-${width}.png`), fullPage: true });

    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const drawer = page.getByRole("dialog", { name: "Appointment settings" });
    await drawer.getByText("Ama Mensah").click();
    await drawer.getByRole("checkbox", { name: "Friday" }).uncheck();
    await drawer.getByRole("button", { name: "Save hours" }).click();
    await expect(page.getByText("Working hours saved.").first()).toBeVisible();
    await expect(drawer.getByText("Mon, Tue, Wed, Thu", { exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`settings-${width}.png`) });
    await drawer.getByLabel("Add a provider").click();
    await page.getByRole("option", { name: "Kofi Boateng" }).click();
    await drawer.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByText("Provider added with weekday hours, 09:00 to 18:00.").first()).toBeVisible();
    await drawer.getByRole("button", { name: "Close appointment settings" }).click();

    await page.getByRole("button", { name: "Open details" }).nth(1).click();
    const details = page.getByRole("dialog", { name: "Older appointment" });
    await details.getByLabel("Provider").click();
    await page.getByRole("option", { name: "Ama Mensah" }).click();
    await details.getByRole("button", { name: "Save changes" }).click();
    await expect.poll(() => writes.at(-1)).toEqual(["PATCH", "/api/bookings/2", { meetingPlatform: "ZOOM", meetingLink: "", providerId: 5 }]);
    expect(writes[0]).toEqual(["PATCH", "/api/bookings/providers/5", { hours: weekdayHours.slice(0, 4) }]);
    expect(writes[1]).toEqual(["POST", "/api/bookings/providers", { userId: 2 }]);
  });
}

test("a new confirmation stays up when the previous one is closing", async ({ page }) => {
  await page.clock.install();
  await mockStaff(page);
  await page.goto("/bookings", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const drawer = page.getByRole("dialog", { name: "Appointment settings" });
  await drawer.getByText("Ama Mensah").click();
  const save = drawer.getByRole("button", { name: "Save hours" });
  await save.click();
  const toast = page.locator(".ui-toast");
  await expect(toast).toHaveAttribute("data-closing", "false");

  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1000)));
  await page.clock.runFor(4200);
  await expect(toast).toHaveAttribute("data-closing", "true");
  await save.click();
  await expect(toast).toHaveAttribute("data-closing", "false");
  await page.clock.runFor(1000);
  await expect(toast).toBeVisible();
});
