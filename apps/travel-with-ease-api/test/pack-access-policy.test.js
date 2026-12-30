import test from "node:test";
import assert from "node:assert/strict";
import {travelPackExpiresAt,canIssueTravelPackLink} from "../src/travel-plans/pack-access-policy.js";
test("pack access lasts through the seventh day following the trip",()=>{
  assert.equal(travelPackExpiresAt("2027-01-20"),"2027-01-28T00:00:00.000Z");
  assert.equal(canIssueTravelPackLink("2027-01-20",Date.parse("2026-12-15T00:00:00Z")),true);
  assert.equal(canIssueTravelPackLink("2027-01-20",Date.parse("2027-01-27T23:59:59.999Z")),true);
  assert.equal(canIssueTravelPackLink("2027-01-20",Date.parse("2027-01-28T00:00:00Z")),false);
});
test("pack expiry handles year rollover, leap days and revised trip dates",()=>{
  assert.equal(travelPackExpiresAt("2026-12-29"),"2027-01-06T00:00:00.000Z");
  assert.equal(travelPackExpiresAt("2028-02-29"),"2028-03-08T00:00:00.000Z");
  assert.equal(travelPackExpiresAt("2027-01-25"),"2027-02-02T00:00:00.000Z");
  for(const value of ["2027-02-29","2027-04-31","2027-1-01","",null]) assert.throws(()=>travelPackExpiresAt(value),RangeError);
});
