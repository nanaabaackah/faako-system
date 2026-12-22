import { test } from "node:test";
import assert from "node:assert/strict";
import { proxyDiagnostic as diagnose } from "../src/proxy-diagnostics.js";

const proxyDiagnostic = req => diagnose(req, req.ip);

const visitor = "198.51.100.7", edge = "192.0.2.20", proxy = "100.64.0.3";
const request = ({ forwarded = `${visitor}, ${edge}`, realIp = visitor, ip = proxy } = {}) => ({
  headers: { ...(forwarded && { "x-forwarded-for": forwarded }), ...(realIp && { "x-real-ip": realIp }) },
  socket: { remoteAddress: `::ffff:${proxy}` }, ip,
});

test("describes the hops without exposing visitor or edge addresses", () => {
  const result = proxyDiagnostic(request());
  assert.deepEqual(result, {
    message: "ttngh_proxy_diagnostic", event: "ttngh_proxy_diagnostic", proxyAddress: proxy, forwardedHops: 2,
    lastHopScope: "public", hasRealIp: true, firstHopIsRealIp: true, lastHopIsRealIp: false,
    visitorResolved: false, testForwardedKept: false, testRealIpKept: false,
  });
  for (const address of [visitor, edge]) assert.ok(!JSON.stringify(result).includes(address));
});
test("a public edge hop is not mistaken for the visitor", () => {
  assert.equal(proxyDiagnostic(request({ ip: edge })).visitorResolved, false);
  assert.equal(proxyDiagnostic(request({ ip: visitor })).visitorResolved, true);
  assert.equal(proxyDiagnostic(request({ ip: visitor, realIp: "" })).visitorResolved, false);
});
test("distinguishes internal, public and malformed last hops", () => {
  assert.equal(proxyDiagnostic(request({ forwarded: `${visitor}, 100.64.0.9` })).lastHopScope, "internal");
  assert.equal(proxyDiagnostic(request({ forwarded: `${visitor}, 2001:db8::1` })).lastHopScope, "public");
  const malformed = proxyDiagnostic(request({ forwarded: "secret-value", realIp: "secret-value" }));
  assert.equal(malformed.lastHopScope, "invalid");
  assert.equal(malformed.hasRealIp, false);
  assert.ok(!JSON.stringify(malformed).includes("secret-value"));
});
test("shows whether client-supplied test headers survive the platform", () => {
  const kept = proxyDiagnostic(request({ forwarded: `203.0.113.9, ${visitor}, ${edge}`, realIp: "203.0.113.9" }));
  assert.equal(kept.testForwardedKept, true);
  assert.equal(kept.testRealIpKept, true);
  assert.ok(!JSON.stringify(kept).includes("203.0.113.9"));
});
test("stays silent without a proxy hop, where the socket is the visitor", () => {
  assert.equal(proxyDiagnostic({ headers: {}, socket: { remoteAddress: visitor }, ip: visitor }), null);
});
