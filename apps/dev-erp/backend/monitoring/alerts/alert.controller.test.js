import test from "node:test";
import assert from "node:assert/strict";
import { createAlertController } from "./alert.controller.js";

const user = { userId: 5, organizationId: 9 };
const makeResponse = () => ({ set() {}, json(value) { this.body = value; } });

test("notification pages retain scope, cap requested page size, and expose a stable cursor", async () => {
  const calls = [];
  const prisma = { monitoringNotification: {
    findMany: async (query) => { calls.push(query); return [{ id: 15 }, { id: 14 }, { id: 13 }]; },
    count: async (query) => { calls.push(query); return 7; },
  } };
  const controller = createAlertController({ prisma, isGlobalAdmin: () => false });
  const res = makeResponse();
  await controller.notifications({ user, query: { take: "2", beforeId: "16", unread: "true" } }, res);
  assert.deepEqual(calls[0].where, { OR: [{ userId: 5 }, { userId: null, organizationId: 9 }], readAt: null, id: { lt: 16 } });
  assert.equal(calls[0].take, 3);
  assert.deepEqual(calls[0].orderBy, { id: "desc" });
  assert.equal(res.body.nextBeforeId, 14);
  assert.equal(res.body.unreadCount, 7);
  assert.equal(res.body.notifications.length, 2);
  await controller.notifications({ user, query: { take: "10000" } }, makeResponse());
  assert.equal(calls[2].take, 101);
});

test("marking all notifications read is restricted to visible messages and a captured upper ID", async () => {
  let update;
  const prisma = { monitoringNotification: {
    updateMany: async (query) => { update = query; return { count: 4 }; },
    count: async () => 1,
  } };
  const controller = createAlertController({ prisma, isGlobalAdmin: () => true });
  const res = makeResponse();
  await controller.readAllNotifications({ user, body: { throughId: 20 } }, res);
  assert.deepEqual(update.where, { OR: [{ userId: 5 }, { userId: null, organizationId: null }], readAt: null, id: { lte: 20 } });
  assert.ok(update.data.readAt instanceof Date);
  assert.deepEqual(res.body, { markedCount: 4, unreadCount: 1 });
});

test("even a global admin cannot mark a notification outside their inbox as read", async () => {
  const prisma = { monitoringNotification: {
    findFirst: async ({ where }) => {
      assert.deepEqual(where, { OR: [{ userId: 5 }, { userId: null, organizationId: null }], id: 30 });
      return null;
    },
  } };
  const controller = createAlertController({ prisma, isGlobalAdmin: () => true });
  await assert.rejects(controller.readNotification({ user, params: { id: "30" } }, makeResponse()), { status: 404 });
});
