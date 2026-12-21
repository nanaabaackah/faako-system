import { test } from "node:test";
import assert from "node:assert/strict";
import { proxyDiagnostic } from "../src/proxy-diagnostics.js";

test("reports the proxy hop without exposing visitor addresses", () => {
  const req = { headers: { "x-forwarded-for": "203.0.113.9, 10.1.2.3" }, socket: { remoteAddress: "10.4.5.6" }, ip: "10.4.5.6" };
  const result = proxyDiagnostic(req);
  assert.deepEqual(result, { event: "ttngh_proxy_diagnostic", proxyAddress: "10.4.5.6", forwardedHops: 2, visitorResolved: false });
  assert.ok(!JSON.stringify(result).includes("203.0.113.9"));
});
test("shows when trust settings resolve the visitor", () => {
  const req = { headers: { "x-forwarded-for": "203.0.113.9" }, socket: { remoteAddress: "10.4.5.6" }, ip: "203.0.113.9" };
  assert.equal(proxyDiagnostic(req).visitorResolved, true);
  assert.ok(!JSON.stringify(proxyDiagnostic(req)).includes("203.0.113.9"));
});
test("stays silent without a proxy hop, where the socket is the visitor", () => {
  assert.equal(proxyDiagnostic({ headers: {}, socket: { remoteAddress: "198.51.100.7" }, ip: "198.51.100.7" }), null);
});
