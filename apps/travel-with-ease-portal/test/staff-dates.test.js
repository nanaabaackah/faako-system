import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { ghanaToday, staffDate, staffDateTime } from "../src/lib/staffDates.js";

test("staff timestamps are Ghana time on any computer", () => {
  const original = process.env.TZ;
  for (const zone of ["America/Toronto", "Asia/Tokyo"]) {
    process.env.TZ = zone;
    assert.equal(staffDateTime("2026-12-21T23:05:00Z"), "21 Dec 2026, 23:05 GMT");
    assert.equal(staffDate("2026-12-21T23:05:00Z"), "21 Dec 2026");
    assert.equal(ghanaToday(new Date("2026-12-21T00:30:00Z")), "2026-12-21");
  }
  if (original === undefined) delete process.env.TZ; else process.env.TZ = original;
  assert.equal(staffDateTime(null), "—");
  assert.equal(staffDateTime("bad", "Not known"), "Not known");
});
test("components format timestamps through the shared helper", () => {
  const folder = new URL("../src/components/", import.meta.url);
  for (const file of readdirSync(folder).filter(name => name.endsWith(".jsx"))) assert.doesNotMatch(readFileSync(new URL(file, folder), "utf8"), /\.toLocale(Date|Time)?String\(/, file);
});
