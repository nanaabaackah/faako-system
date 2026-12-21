import assert from "node:assert/strict";
import test from "node:test";
import prismaPkg from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { createPublicBooking, createStaffBooking, updateStaffBooking } from "./bookingWrites.js";
import { sendDueReminders } from "./reminders.js";
import { createBookingProviderHandlers } from "./providers.routes.js";

const databaseUrl = process.env.DEV_ERP_TEST_DATABASE_URL || "";
if (databaseUrl) {
  const { hostname, pathname } = new URL(databaseUrl);
  if (!["localhost", "127.0.0.1", "::1"].includes(hostname) || !/(?:^|[_-])(test|tmp|disposable)(?:$|[_-])/i.test(pathname.slice(1))) {
    throw new Error("DEV_ERP_TEST_DATABASE_URL must identify a disposable loopback test database.");
  }
}
const at = (value) => new Date(value);
const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });

// Expects a migrated, disposable database.
test("booking rules hold on disposable PostgreSQL", { skip: !databaseUrl, timeout: 60_000 }, async (t) => {
  const pool = new Pool({ connectionString: databaseUrl });
  const prisma = new prismaPkg.PrismaClient({ adapter: new PrismaPg(pool) });
  t.after(async () => { await prisma.$disconnect(); await pool.end(); });
  const tag = `booking-${Date.now()}`;
  const organization = async (name) => {
    const org = await prisma.organization.create({ data: { name, slug: `${tag}-${name}` } });
    const role = await prisma.role.create({ data: { organizationId: org.id, name: "Admin" } });
    const users = [];
    for (const first of ["Ama", "Kofi"]) {
      users.push(await prisma.user.create({ data: { organizationId: org.id, roleId: role.id, firstName: first, lastName: name, fullName: `${first} ${name}`, email: `${tag}-${name}-${first}@example.invalid`, password: "x" } }));
    }
    return { org, users };
  };
  const a = await organization("alpha");
  const b = await organization("beta");
  const handlers = createBookingProviderHandlers({ prisma, now: () => at("2027-01-01T09:00:00Z") });
  const call = async (handler, owner, { params = {}, body = {}, query = {} } = {}) => {
    const res = response();
    await handler({ params, body, query, user: { userId: owner.users[0].id, organizationId: owner.org.id, fullName: "Test Admin" } }, res);
    return res;
  };
  const book = (owner, startAt, endAt, providerId = null) => createPublicBooking({
    prisma, organizationId: owner.org.id, timezone: "Africa/Accra", providerId,
    data: { title: "Consultation", startAt: at(startAt), endAt: at(endAt), status: "CONFIRMED", source: "MANUAL" },
  });
  const outcomes = async (promises) => (await Promise.allSettled(promises)).map(({ value, reason }) => value ? "ok" : reason.code || reason.message);

  await t.test("without providers, one shared calendar takes one booking", async () => {
    const results = await outcomes([1, 2, 3].map(() => book(b, "2027-01-11T09:00:00Z", "2027-01-11T10:00:00Z")));
    assert.deepEqual(results.sort(), ["BOOKING_CONFLICT", "BOOKING_CONFLICT", "ok"]);
  });

  let first;
  let second;
  await t.test("providers are active users of the same organisation, added once", async () => {
    first = (await call(handlers.create, a, { body: { userId: a.users[0].id } })).body;
    second = (await call(handlers.create, a, { body: { userId: a.users[1].id } })).body;
    assert.equal(first.hours.length, 5);
    assert.equal((await call(handlers.create, a, { body: { userId: a.users[0].id } })).statusCode, 409);
    assert.equal((await call(handlers.create, a, { body: { userId: b.users[0].id } })).statusCode, 400);
    assert.equal((await call(handlers.update, b, { params: { id: first.id }, body: { isActive: false } })).statusCode, 404);
    assert.equal(await prisma.auditLog.count({ where: { organizationId: a.org.id, action: "BOOKING_PROVIDER_ADDED" } }), 2);
  });

  await t.test("simultaneous requests fill each provider once", async () => {
    const results = await outcomes([1, 2, 3, 4].map(() => book(a, "2027-01-11T09:00:00Z", "2027-01-11T10:00:00Z")));
    assert.deepEqual(results.sort(), ["BOOKING_CONFLICT", "BOOKING_CONFLICT", "ok", "ok"]);
    const rows = await prisma.booking.findMany({ where: { organizationId: a.org.id } });
    assert.deepEqual(rows.map(({ providerId }) => providerId).sort((x, y) => x - y), [first.id, second.id]);
  });

  await t.test("a chosen provider must be free, working and from this organisation", async () => {
    await book(a, "2027-01-11T11:00:00Z", "2027-01-11T12:00:00Z", first.id);
    assert.deepEqual(await outcomes([book(a, "2027-01-11T11:30:00Z", "2027-01-11T12:30:00Z", first.id)]), ["BOOKING_CONFLICT"]);
    assert.deepEqual(await outcomes([book(a, "2027-01-11T20:00:00Z", "2027-01-11T21:00:00Z", first.id)]), ["BOOKING_CONFLICT"]);
    assert.deepEqual(await outcomes([book(b, "2027-01-12T09:00:00Z", "2027-01-12T10:00:00Z", first.id)]), ["BOOKING_PROVIDER_INVALID"]);
    const added = await call(handlers.addTimeOff, a, { params: { id: first.id }, body: { startDate: "2027-01-13", endDate: "2027-01-14" } });
    assert.deepEqual(added.body.timeOff.map(({ startDate, endDate }) => [startDate, endDate]), [["2027-01-13", "2027-01-14"]]);
    assert.deepEqual(await outcomes([book(a, "2027-01-14T09:00:00Z", "2027-01-14T10:00:00Z", first.id)]), ["BOOKING_CONFLICT"]);
    assert.equal((await call(handlers.removeTimeOff, b, { params: { id: first.id, timeOffId: added.body.timeOff[0].id } })).statusCode, 404);
  });

  await t.test("staff can book outside hours but never over another appointment", async () => {
    const data = { title: "Evening call", startAt: at("2027-01-11T20:00:00Z"), endAt: at("2027-01-11T21:00:00Z"), status: "CONFIRMED", source: "MANUAL", providerId: first.id };
    const evening = await createStaffBooking({ prisma, organizationId: a.org.id, data });
    assert.equal(evening.provider.user.fullName, "Ama alpha");
    assert.deepEqual(await outcomes([createStaffBooking({ prisma, organizationId: a.org.id, data })]), ["BOOKING_CONFLICT"]);
    assert.deepEqual(await outcomes([createStaffBooking({ prisma, organizationId: a.org.id, data: { ...data, providerId: null } })]), ["BOOKING_CONFLICT"]);
    assert.deepEqual(await outcomes([createStaffBooking({ prisma, organizationId: b.org.id, data })]), ["BOOKING_PROVIDER_INVALID"]);
    assert.deepEqual(await outcomes([updateStaffBooking({ prisma, organizationId: b.org.id, id: evening.id, updates: { title: "x" } })]), ["BOOKING_CHANGED"]);
    assert.deepEqual(await outcomes([updateStaffBooking({ prisma, organizationId: a.org.id, id: evening.id, updates: { startAt: at("2027-01-11T11:00:00Z"), endAt: at("2027-01-11T12:00:00Z") } })]), ["BOOKING_CONFLICT"]);
    const moved = await updateStaffBooking({ prisma, organizationId: a.org.id, id: evening.id, updates: { providerId: second.id } });
    assert.equal(moved.providerId, second.id);
  });

  await t.test("public slots hide staff details, and suspended users are not offered", async () => {
    const slots = (query = {}) => call(handlers.publicSlots, a, { params: { orgSlug: a.org.slug }, query: { from: "2027-01-11", ...query } });
    const all = (await slots()).body;
    assert.deepEqual(all.providers, [{ id: first.id, name: "Ama alpha" }, { id: second.id, name: "Kofi alpha" }]);
    assert.equal(all.days[0].slots.some(({ minute }) => minute === 540), false);
    assert.equal(all.days[0].slots.some(({ minute }) => minute === 660), true);
    assert.equal((await slots({ providerId: String(first.id) })).body.days[0].slots.some(({ minute }) => minute === 660), false);
    await prisma.user.update({ where: { id: a.users[1].id }, data: { status: "SUSPENDED" } });
    assert.deepEqual((await slots()).body.providers.map(({ id }) => id), [first.id]);
    assert.equal((await slots({ providerId: String(second.id) })).statusCode, 400);
    for (const query of [{ from: "2020-01-01" }, { from: "2027-02-31" }, { from: ["2027-01-11"] }, { duration: "5000" }]) assert.equal((await slots(query)).statusCode, 400);
  });

  await t.test("reminders are opt-in, sent once by competing workers, and follow a reschedule", async () => {
    const c = await organization("gamma");
    const start = at("2027-02-02T12:00:00Z");
    const make = (values = {}) => prisma.booking.create({ data: {
      organizationId: c.org.id, title: "Consultation", startAt: start, endAt: new Date(start.getTime() + 3_600_000), status: "CONFIRMED", source: "MANUAL",
      attendeeEmail: "client@example.invalid", attendeeName: "Client", createdAt: at("2027-01-20T12:00:00Z"), ...values,
    } });
    const booking = await make();
    await make({ status: "TENTATIVE" });
    await make({ source: "GOOGLE_CALENDAR", externalId: "x" });
    await make({ attendeeEmail: null });
    const sent = [];
    let failing = false;
    const sendEmail = async (message) => { if (failing) throw new Error("Provider unavailable"); sent.push(message); };
    const run = (now) => sendDueReminders({ prisma, sendEmail, now: at(now) });

    await run("2027-02-01T13:00:00Z");
    assert.equal(sent.length, 0, "off by default");
    await prisma.bookingSettings.create({ data: { organizationId: c.org.id, remindersEnabled: true } });
    await run("2027-02-01T11:00:00Z");
    assert.equal(sent.length, 0, "too early");
    await Promise.all([1, 2, 3].map(() => run("2027-02-01T13:00:00Z")));
    await run("2027-02-01T13:05:00Z");
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0].recipients, ["client@example.invalid"]);
    assert.match(sent[0].text, /2 February 2027.*12:00 \(Africa\/Accra\)/);
    await run("2027-02-01T18:00:00Z");
    assert.equal(sent.length, 1, "between windows");

    failing = true;
    assert.equal((await run("2027-02-02T11:05:00Z")).failed, 1);
    failing = false;
    await Promise.all([1, 2].map(() => run("2027-02-02T11:10:00Z")));
    assert.equal(sent.length, 2, "a failed reminder is retried once");
    assert.notEqual(sent[0].idempotencyKey, sent[1].idempotencyKey);

    const moved = at("2027-02-05T12:00:00Z");
    await prisma.booking.update({ where: { id: booking.id }, data: { startAt: moved, endAt: new Date(moved.getTime() + 3_600_000) } });
    await run("2027-02-04T12:30:00Z");
    assert.equal(sent.length, 3, "a new time gets a new reminder");
    await prisma.booking.update({ where: { id: booking.id }, data: { status: "CANCELED" } });
    await run("2027-02-05T11:30:00Z");
    assert.equal(sent.length, 3, "cancelled");

    await make({ startAt: at("2027-02-10T12:00:00Z"), endAt: at("2027-02-10T13:00:00Z"), createdAt: at("2027-02-09T13:00:00Z") });
    await run("2027-02-09T13:05:00Z");
    assert.equal(sent.length, 3, "just booked, so no day-before reminder");
    await run("2027-02-10T11:55:00Z");
    assert.equal(sent.length, 3, "a missed window is skipped");
    await run("2027-02-10T11:15:00Z");
    assert.equal(sent.length, 4, "the hour-before reminder is still sent");
  });
});
