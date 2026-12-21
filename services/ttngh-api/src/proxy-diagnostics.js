import { BlockList, isIP } from "node:net";

/**
 * Temporary diagnostic for choosing how visitors are identified behind Railway
 * (audit F-06). It reports the address of the proxy that connected to the API,
 * plus yes/no facts about the forwarded headers. Visitor addresses and header
 * values are never returned. Remove once the setting is chosen and verified.
 */
const internal = new BlockList();
for (const [network, prefix] of [["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["172.16.0.0", 12], ["192.168.0.0", 16]]) internal.addSubnet(network, prefix, "ipv4");
internal.addAddress("::1", "ipv6");
internal.addSubnet("fc00::", 7, "ipv6");
// Reserved for documentation (RFC 5737), so never a real visitor. Send it in a
// test request to learn whether the platform keeps client-supplied headers.
const testNet = new BlockList();
testNet.addSubnet("203.0.113.0", 24, "ipv4");

const clean = value => String(value || "").trim().replace(/^::ffff:(?=\d+\.)/i, "");
const inList = (list, address) => isIP(address) > 0 && list.check(address, isIP(address) === 6 ? "ipv6" : "ipv4");

export function proxyDiagnostic(req, resolvedAddress) {
  const forwarded = String(req.headers["x-forwarded-for"] || "").split(",").map(clean).filter(Boolean);
  if (!forwarded.length) return null; // No proxy hop: the socket address would be the visitor's own.
  const realIp = clean(req.headers["x-real-ip"]);
  const hasRealIp = isIP(realIp) > 0;
  const lastHop = forwarded.at(-1);
  return {
    message: "ttngh_proxy_diagnostic",
    event: "ttngh_proxy_diagnostic",
    proxyAddress: clean(req.socket?.remoteAddress) || "unknown",
    forwardedHops: forwarded.length,
    lastHopScope: !isIP(lastHop) ? "invalid" : inList(internal, lastHop) ? "internal" : "public",
    hasRealIp,
    firstHopIsRealIp: hasRealIp && forwarded[0] === realIp,
    lastHopIsRealIp: hasRealIp && lastHop === realIp,
    // Railway documents X-Real-IP as the visitor's address.
    visitorResolved: hasRealIp && clean(resolvedAddress) === realIp,
    testForwardedKept: forwarded.some(hop => inList(testNet, hop)),
    testRealIpKept: inList(testNet, realIp),
  };
}
