import test from "node:test";
import assert from "node:assert/strict";
import { forwardedShape, forwardedShapeLogger } from "../src/security/forwarded-shape.js";

const request = (host, headers = {}) => ({ headers: { host, ...headers } });

test("the forwarded shape holds counts and flags, never an address", () => {
  const shape = forwardedShape(request("staging-api.travelwitheasegh.com", { "x-forwarded-for": "198.51.100.7, 203.0.113.9", "cf-connecting-ip": "198.51.100.7" }), 1);
  assert.deepEqual(shape, { host: "api", forwardedEntries: 2, cfConnectingIp: true, realIp: false, trustedHops: 1 });
  assert.doesNotMatch(JSON.stringify(shape), /198\.51|203\.0/);
  assert.equal(forwardedShape(request("portal-staging.travelwitheasegh.com")).host, "portal");
  assert.equal(forwardedShape(request("w0j5ln99.up.railway.app")).host, "other");
  assert.equal(forwardedShape(request("x", { "x-forwarded-for": Array(40).fill("1.1.1.1").join(",") })).forwardedEntries, 10, "Capped");
});

test("each shape is logged at most once an hour", () => {
  let now = 0;
  const lines = [];
  const middleware = forwardedShapeLogger({ logger: { info: entry => lines.push(entry) }, clock: () => now });
  const pass = req => middleware(req, {}, () => {});
  const api = request("api.travelwitheasegh.com", { "x-forwarded-for": "198.51.100.7" });
  pass(api); pass(api); pass(request("portal.travelwitheasegh.com", { "x-forwarded-for": "198.51.100.7, 162.158.1.1" }));
  assert.deepEqual(lines.map(line => [line.eventName, line.host, line.forwardedEntries]), [["proxy.forwarded_shape", "api", 1], ["proxy.forwarded_shape", "portal", 2]]);
  now = 60 * 60_000;
  pass(api);
  assert.equal(lines.length, 3);
});
