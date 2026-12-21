import assert from "node:assert/strict";
import test from "node:test";
import { createWorkCounts } from "./workCounts.js";

const fixture = () => {
  const queries = {};
  const model = (name, count) => ({ count: async ({ where }) => { queries[name] = where; return count; } });
  const now = new Date("2026-12-21T09:00:00Z");
  return { queries, now, read: createWorkCounts({ prisma: { project: model("projects", 4), proposal: model("proposals", 2), booking: model("bookings", 3) }, now: () => now }) };
};

test("counts stay in the person's organisation and leave out finished work", async () => {
  const { queries, now, read } = fixture();
  assert.deepEqual(await read({ organizationId: 7, roleName: "Admin" }, { organizationId: 7 }), { projects: 4, proposals: 2, bookings: 3 });
  for (const where of Object.values(queries)) assert.equal(where.organizationId, 7);
  assert.deepEqual(queries.projects.stage.in, ["SCOPING", "ACTIVE", "REVIEW"]);
  assert.equal(queries.projects.archivedAt, null);
  assert.deepEqual(queries.bookings.startAt, { gte: now });
});

test("a module someone cannot open is neither counted nor queried", async () => {
  const { queries, read } = fixture();
  assert.deepEqual(await read({ organizationId: 7, roleName: "Viewer", modules: ["dashboard", "projects"] }, { organizationId: 7 }), { projects: 4 });
  assert.deepEqual(Object.keys(queries), ["projects"]);
});
