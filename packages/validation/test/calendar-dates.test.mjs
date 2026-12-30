import assert from "node:assert/strict";
import test from "node:test";
import { formatDate, formatDateRange } from "../src/index.js";

test("calendar dates and ranges share one format and never shift", () => {
  assert.equal(formatDate("2027-02-12"), "12 Feb 2027");
  assert.equal(formatDate("2027-02-12T23:30:00-05:00"), "12 Feb 2027");
  assert.equal(formatDateRange("2027-02-12", "2027-02-19"), "12–19 Feb 2027");
  assert.equal(formatDateRange("2027-02-28", "2027-03-03"), "28 Feb – 3 Mar 2027");
  assert.equal(formatDateRange("2026-12-30", "2027-01-02"), "30 Dec 2026 – 2 Jan 2027");
  assert.equal(formatDateRange("2027-02-12", "2027-02-12"), "12 Feb 2027");
  for (const bad of ["", null, undefined, "soon", "2027-02-30"]) { assert.equal(formatDate(bad), ""); assert.equal(formatDateRange("2027-02-12", bad), ""); }
  assert.equal(formatDateRange("2027-03-03", "2027-02-28"), "");
});
