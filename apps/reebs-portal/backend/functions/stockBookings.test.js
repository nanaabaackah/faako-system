import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

process.env.REEBS_SKIP_ENV_FILES = "true";
const { resolveHousekeepingAction, summarizeBookingWindows } = await import("./stockBookings.js");
const { REEBS_HANDLER_MODULES } = await import("../moduleGate.js");

const source = readFileSync(new URL("./stockBookings.js", import.meta.url), "utf8");
const today = "2026-12-25";

test("D3: only a past confirmed booking can be completed and a past pending one cancelled", () => {
  assert.deepEqual(resolveHousekeepingAction({ status: "confirmed", eventEndDate: "2026-12-20", today }), {
    action: "complete",
    nextStatus: "completed",
    auditAction: "BOOKING_COMPLETED",
  });
  assert.equal(resolveHousekeepingAction({ status: "Pending", eventEndDate: new Date("2026-11-02T10:00:00Z"), today }).nextStatus, "cancelled");
});

test("D3: bookings still running or ahead, and closed ones, are refused", () => {
  assert.equal(resolveHousekeepingAction({ status: "confirmed", eventEndDate: today, today }).code, "BOOKING_NOT_PAST");
  assert.equal(resolveHousekeepingAction({ status: "pending", eventEndDate: "2027-01-03", today }).code, "BOOKING_NOT_PAST");
  assert.equal(resolveHousekeepingAction({ status: "confirmed", eventEndDate: null, today }).code, "BOOKING_NOT_PAST");
  for (const status of ["completed", "cancelled", "canceled", "", "weird"]) {
    assert.equal(resolveHousekeepingAction({ status, eventEndDate: "2026-01-01", today }).code, "BOOKING_LOCKED", status);
  }
});

test("windows are summarised by date against today", () => {
  const summary = summarizeBookingWindows([
    { eventDate: "2026-12-01", eventEndDate: "2026-12-02", quantity: 4 },
    { eventDate: "2026-12-24", eventEndDate: "2026-12-26", quantity: 2 },
    { eventDate: "2026-12-25", eventEndDate: "2026-12-25", quantity: 1 },
    { eventDate: "2027-01-10", eventEndDate: "2027-01-11", quantity: 3 },
  ], today);
  assert.deepEqual(summary, { open: 4, past: 1, upcoming: 3, committedToday: 3 });
});

test("the handler is gated under Stock and scopes every query to the organisation", () => {
  assert.equal(REEBS_HANDLER_MODULES.stockBookings, "stock");
  assert.match(source, /permission: "inventory:read"/);
  assert.match(source, /hasAnyRole\(authUser, \["owner", "admin"\]\)/);
  assert.match(source, /if \(!canClose\) \{\s*return json\(event, 403/);
  assert.match(source, /bi\."organizationId" = \$1/);
  assert.match(source, /b\."organizationId" = \$2/);
  assert.match(source, /isCrossSiteBrowserRequest\(event\)/);
});

test("no customer details are read, and the close is audited inside its transaction", () => {
  for (const column of ["customerId", "customerNotes", "venueAddress", "internalNotes", "totalAmount"]) {
    assert.equal(source.includes(column), false, column);
  }
  const post = source.slice(source.indexOf('await client.query("BEGIN")'));
  assert.ok(post.indexOf("writeAuditLog(client") < post.indexOf('client.query("COMMIT")'));
  assert.match(post, /source: "stock_housekeeping"/);
  assert.match(post, /"reservedQty" = GREATEST\("reservedQty" - \$1, 0\)/);
  assert.match(post, /FOR UPDATE/);
});
