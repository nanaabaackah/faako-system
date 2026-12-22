import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { trustedProxyList, visitorAddress, visitorKey } from "../src/visitor-address.js";

const railway = trustedProxyList(["100.64.0.0/10"]);
const request = (connection, headers = {}) => ({ headers, socket: { remoteAddress: connection } });

test("believes X-Real-IP only from a trusted proxy", () => {
  const headers = { "x-real-ip": "198.51.100.7", "x-forwarded-for": "198.51.100.7, 192.0.2.20" };
  assert.equal(visitorAddress(request("100.64.0.11", headers), railway), "198.51.100.7");
  assert.equal(visitorAddress(request("::ffff:100.64.0.11", headers), railway), "198.51.100.7");
  assert.equal(visitorAddress(request("192.0.2.99", headers), railway), "192.0.2.99");
  assert.equal(visitorAddress(request("100.64.0.11", headers), trustedProxyList([])), "100.64.0.11");
});
test("falls back to the connection when X-Real-IP is missing or malformed", () => {
  for (const value of [undefined, "", "not-an-address", "198.51.100.7, 192.0.2.20"]) assert.equal(visitorAddress(request("100.64.0.11", { "x-real-ip": value }), railway), "100.64.0.11");
});
test("IPv6 visitors cannot rotate within their subnet", () => {
  const key = realIp => visitorKey(request("100.64.0.11", { "x-real-ip": realIp }), railway);
  assert.equal(key("2001:db8:1:1::1"), key("2001:db8:1:1::2"));
  assert.notEqual(key("2001:db8:1::1"), key("2001:db8:2::1"));
});
test("configuration rejects unsafe or malformed proxy ranges", () => {
  const load = value => loadConfig({ TTNGH_ALLOWED_ORIGINS: "https://example.org", TTNGH_TRUSTED_PROXY_CIDRS: value });
  for (const value of ["*", "0.0.0.0/0", "::/0", "loopback", "100.64.0.0/33", "100.64.0.0/", "100.64.0.0/10/1"]) assert.throws(() => load(value), /TTNGH_TRUSTED_PROXY_CIDRS/, value);
  assert.deepEqual(load("100.64.0.0/10, fd00::/8").trustedProxies, ["100.64.0.0/10", "fd00::/8"]);
  assert.deepEqual(load("").trustedProxies, []);
});
test("the enquiry limit follows each visitor, not the shared edge or proxy", async t => {
  const origin = "https://example.org";
  const config = { ...loadConfig({ TTNGH_ALLOWED_ORIGINS: origin, TTNGH_TRUSTED_PROXY_CIDRS: "127.0.0.1" }), enabled: true, limit: 2 };
  const server = createApp(config).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.close(); server.closeAllConnections(); });
  const send = async (visitor, forwarded = `${visitor}, 192.0.2.20`) => (await fetch(`http://127.0.0.1:${server.address().port}/api/enquiries`, {
    method: "POST", body: "{}", headers: { Origin: origin, "Content-Type": "application/json", "X-Real-IP": visitor, "X-Forwarded-For": forwarded },
  })).status;
  assert.deepEqual([await send("198.51.100.7"), await send("198.51.100.7"), await send("198.51.100.7")], [400, 400, 429]);
  assert.equal(await send("198.51.100.7", "198.51.100.99"), 429, "changing X-Forwarded-For does not reset the limit");
  assert.equal(await send("198.51.100.8"), 400, "another visitor through the same edge is unaffected");
});
