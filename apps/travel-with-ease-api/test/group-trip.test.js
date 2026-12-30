import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isAllowedPortalApiRoute } from "../src/portal/proxy.js";
import { groupTripSql, groupTripSwitchableSql } from "../src/travel-plans/trip-type.js";

test("marking a pack as a group trip is a staff write route behind the portal proxy", () => {
  assert.equal(isAllowedPortalApiRoute("POST", "/api/agent/travel-plans/TP-ABCDEF123456/group-trip"), true);
  assert.equal(isAllowedPortalApiRoute("GET", "/api/agent/travel-plans/TP-ABCDEF123456/group-trip"), false);
  const routes = readFileSync(new URL("../src/travel-plans/routes.js", import.meta.url), "utf8");
  assert.match(routes, /router\.post\("\/:reference\/group-trip", auth\.requireMutation, auth\.requirePermission\("plans\.write"\)/);
  assert.match(routes, /z\.object\(\{ groupTrip: z\.boolean\(\) \}\)\.strict\(\)/);
});

test("a marked scratch or template pack counts as a group trip; other packs keep their rule", () => {
  assert.match(groupTripSql("p"), /^\(p\.group_trip_marked OR p\.proposal_snapshot_revision_id IS NOT NULL OR/);
  assert.equal(groupTripSwitchableSql("p"), "(p.stage = 'pack' AND p.source_kind IN ('scratch','template') AND p.proposal_snapshot_revision_id IS NULL)");
  const repository = readFileSync(new URL("../src/travel-plans/repository.js", import.meta.url), "utf8");
  assert.match(repository, /action: groupTrip \? "travel_plan\.group_trip_marked" : "travel_plan\.group_trip_cleared"/);
  assert.match(repository, /Clear the extra seat boxes on each flight before turning off Group trip\./);
});

test("migration 052 is additive and the database limits the mark to scratch and template packs", () => {
  const migration = readFileSync(new URL("../db/migrations/052_group_trip_marker.sql", import.meta.url), "utf8");
  assert.doesNotMatch(migration, /\bDROP (TABLE|COLUMN|TRIGGER|FUNCTION|INDEX|CONSTRAINT)\b/i, "additive only");
  assert.match(migration, /ADD COLUMN group_trip_marked BOOLEAN NOT NULL DEFAULT false/);
  assert.match(migration, /CHECK \(NOT group_trip_marked OR \(stage = 'pack' AND source_kind IN \('scratch','template'\)\)\)/);
});
