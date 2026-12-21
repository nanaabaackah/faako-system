import assert from "node:assert/strict";
import test from "node:test";
import { createCapabilityAccessMiddleware } from "../auth/capabilities.js";
import { createModuleSettings } from "./moduleSettings.js";

const fakePrisma = () => {
  const rows = [];
  let reads = 0;
  return {
    rows,
    reads: () => reads,
    moduleSetting: {
      findMany: async ({ where }) => {
        reads += 1;
        return rows.filter((row) => Object.entries(where).every(([key, value]) => row[key] === value));
      },
      upsert: async ({ where: { organizationId_moduleKey: id }, update, create }) => {
        const row = rows.find((item) => item.organizationId === id.organizationId && item.moduleKey === id.moduleKey);
        if (row) return Object.assign(row, update);
        rows.push(create);
        return create;
      },
    },
  };
};

test("modules are on until turned off, for one organisation at a time, and can come back", async () => {
  const prisma = fakePrisma();
  const settings = createModuleSettings({ prisma });
  assert.equal(await settings.isModuleEnabled(1, "rent"), true);
  await settings.setModuleEnabled({ organizationId: 1, key: "rent", enabled: false, userId: 7 });
  assert.equal(await settings.isModuleEnabled(1, "rent"), false);
  assert.equal(await settings.isModuleEnabled(2, "rent"), true);
  assert.deepEqual(await settings.organizationsWithout("rent"), [1]);
  await settings.setModuleEnabled({ organizationId: 1, key: "rent", enabled: true, userId: 7 });
  assert.equal(await settings.isModuleEnabled(1, "rent"), true);
  assert.equal(prisma.rows.length, 1);
});

test("essential modules cannot be turned off, even by a stray database row", async () => {
  const prisma = fakePrisma();
  const settings = createModuleSettings({ prisma });
  assert.equal(await settings.setModuleEnabled({ organizationId: 1, key: "settings", enabled: false }), null);
  prisma.rows.push({ organizationId: 1, moduleKey: "audit-logs", enabled: false });
  assert.deepEqual(await settings.getDisabledModules(1), []);
});

test("repeat checks use a short cache", async () => {
  let time = 0;
  const prisma = fakePrisma();
  const settings = createModuleSettings({ prisma, now: () => time });
  await settings.getDisabledModules(1);
  await settings.getDisabledModules(1);
  assert.equal(prisma.reads(), 1);
  time = 15_000;
  await settings.getDisabledModules(1);
  assert.equal(prisma.reads(), 2);
});

const request = async (user, disabled) => {
  const middleware = createCapabilityAccessMiddleware({
    resolveAuthenticatedPayload: async () => user,
    extractAllowedModules: ({ modules }) => modules,
    routeCapabilities: [{ pattern: /^\/api\/rent/, modules: ["rent"] }, { pattern: /^\/api\/shared/, modules: ["rent", "accounting"] }],
    getDisabledModules: async () => disabled,
  });
  const run = async (path) => {
    let result = "allowed";
    const res = { status: (code) => { result = code; return res; }, json: (body) => { result = `${result} ${body.code || ""}`.trim(); } };
    await middleware({ baseUrl: "/api", path: path.slice(4), originalUrl: path }, res, (error) => { if (error) throw error; });
    return result;
  };
  return { rent: await run("/api/rent/dashboard"), shared: await run("/api/shared") };
};

test("a module that is off is closed to Admins too, but never opens others", async () => {
  const admin = { organizationId: 1, roleName: "Admin", modules: [] };
  const landlord = { organizationId: 1, roleName: "Landlord", modules: ["rent"] };
  assert.deepEqual(await request(admin, []), { rent: "allowed", shared: "allowed" });
  assert.deepEqual(await request(admin, ["rent"]), { rent: "403 MODULE_DISABLED", shared: "allowed" });
  assert.deepEqual(await request(landlord, ["rent"]), { rent: "403 MODULE_DISABLED", shared: "403" });
});
