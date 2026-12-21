import test from "node:test";
import assert from "node:assert/strict";
import { createNotificationSummary, getHealthAttentionCount, getOverdueAccountingCount } from "./notificationSummary.js";

const now = new Date("2026-12-06T12:00:00Z");

test("health attention excludes unconfigured and unknown services", () => {
  assert.equal(getHealthAttentionCount({
    systemEntries: [{ status: "ok" }, { status: "error" }, { status: "not_configured" }, { status: "unknown" }],
    pageSurfaceOverview: [{ aggregateStatus: "degraded" }, { aggregateStatus: "offline" }, { aggregateStatus: "online" }],
  }), 3);
});

test("a module that is turned off is never counted", async () => {
  const summary = createNotificationSummary({ prisma: {}, now: () => now, getDisabledModules: async () => ["rent"] });
  const result = await summary({ userId: 3, organizationId: 4, roleName: "Tenant", email: "tenant@example.com", modules: ["rent"] });
  assert.deepEqual(result.counts, {});
});

test("rent-only tenant receives only a scoped rent count", async () => {
  const summary = createNotificationSummary({
    prisma: {}, now: () => now,
    countRentOutstanding: async (where, date) => {
      assert.deepEqual(where, { organizationId: 4, tenantEmail: { equals: "tenant@example.com", mode: "insensitive" } });
      assert.equal(date, now);
      return 2;
    },
  });
  const result = await summary({ userId: 3, organizationId: 4, roleName: "Tenant", email: "tenant@example.com", modules: ["rent"] });
  assert.deepEqual(result.counts, { "/dashboard": 2 });
  assert.equal(result.incidentUnreadCount, null);
});

test("restricted users only query authorized modules and partial failures remain explicit", async () => {
  const summary = createNotificationSummary({
    prisma: { booking: { count: async ({ where }) => {
      assert.equal(where.organizationId, 4);
      assert.equal(where.status.not, "CANCELED");
      assert.equal(where.startAt.gte, now);
      return 3;
    } } }, now: () => now,
    resolveOrganizationReadScope: async () => ({ organizationFilter: { organizationId: 4 } }),
  });
  const result = await summary({ organizationId: 4, roleName: "Member", modules: ["bookings", "invoicing"] });
  assert.deepEqual(result.counts, { "/appointments": 3 });
  assert.deepEqual(result.unavailable, ["/finance"]);
});

test("accounting count excludes duplicate invoice revenue, settled receivables and archived records", async () => {
  const scope = { organizationId: 4 };
  const prisma = {
    accountingEntry: { findMany: async ({ where }) => {
      assert.deepEqual(where, { ...scope, archivedAt: null, status: "OVERDUE" });
      return [{ type: "REVENUE", invoiceNumber: "INV-1", dueAt: now }, { type: "EXPENSE", dueAt: now }];
    } },
    invoice: { findMany: async ({ where, select }) => {
      assert.equal(where.organizationId, 4);
      assert.equal(where.archivedAt, null);
      if (select.invoiceNumber) return [{ invoiceNumber: "INV-1" }];
      return [
        { status: "SENT", total: 100, paidAmount: 20, dueDate: new Date("2026-12-01") },
        { status: "PAID", total: 100, paidAmount: 100, dueDate: new Date("2026-12-01") },
        { status: "SENT", total: 100, paidAmount: 0, dueDate: new Date("2026-12-20") },
      ];
    } },
  };
  assert.equal(await getOverdueAccountingCount(prisma, scope, now), 2);
});

test("incident counts require both module access and incident view capability", async () => {
  const summary = createNotificationSummary({
    prisma: {}, now: () => now,
    readHealthSnapshot: async () => ({ systemEntries: [{ status: "error" }] }),
  });
  const result = await summary({ organizationId: 4, roleName: "Member", modules: ["system-health"], capabilities: [] });
  assert.deepEqual(result.counts, { "/system-health": 1 });
  assert.equal(result.incidentUnreadCount, null);
  assert.equal(result.activeIncidentCount, null);
});

test("Paystack payments awaiting review raise the scoped Finance badge, counting an overdue invoice once", async () => {
  const reviewQueries = [];
  const summary = createNotificationSummary({
    prisma: {
      invoice: { findMany: async () => [{ status: "SENT", total: 100, creditedAmount: 0, paidAmount: 0, dueDate: new Date("2026-12-01") }] },
      accountingEntry: { findMany: async () => [] },
      devErpPaystackPaymentIntent: { count: async ({ where }) => {
        reviewQueries.push(where);
        return where.type === "INVOICE" ? 2 : 3;
      } },
    },
    now: () => now,
    resolveOrganizationReadScope: async () => ({ organizationFilter: { organizationId: 4 } }),
  });
  const result = await summary({ organizationId: 4, roleName: "Member", modules: ["invoicing", "accounting"] });
  assert.deepEqual(result.counts, { "/finance": 6 });
  assert.deepEqual(reviewQueries.sort((a, b) => a.type.localeCompare(b.type)), [
    { organizationId: 4, type: "INVOICE", status: "NEEDS_REVIEW" },
    { organizationId: 4, type: "STANDALONE", status: "NEEDS_REVIEW" },
  ]);
});
