import { BlockList, isIP } from "node:net";
import { ipKeyGenerator } from "express-rate-limit";

const clean = value => String(value || "").trim().replace(/^::ffff:(?=\d+\.)/i, "");
const family = address => isIP(address) === 6 ? "ipv6" : "ipv4";

/** Builds the trusted proxy list. Throws at startup on anything but exact addresses or subnets. */
export function trustedProxyList(entries = []) {
  const trusted = new BlockList();
  for (const entry of entries) {
    const [network, prefix, extra] = entry.split("/");
    const version = isIP(network), bits = version === 6 ? 128 : 32;
    if (!version || extra !== undefined || prefix !== undefined && (!/^\d{1,3}$/.test(prefix) || Number(prefix) < 1 || Number(prefix) > bits)) throw new Error("TTNGH_TRUSTED_PROXY_CIDRS must list exact IP addresses or subnets");
    trusted.addSubnet(network, prefix === undefined ? bits : Number(prefix), family(network));
  }
  return trusted;
}

/**
 * The address used for rate limiting. Railway replaces any client-supplied
 * X-Real-IP with the visitor's address, so the header is believed only when a
 * trusted proxy made the connection. X-Forwarded-For is not used: its last hop
 * is a public Railway edge shared by many visitors.
 */
export function visitorAddress(req, trusted) {
  const connection = clean(req.socket?.remoteAddress);
  const realIp = clean(req.headers["x-real-ip"]);
  return isIP(connection) && isIP(realIp) && trusted.check(connection, family(connection)) ? realIp : connection;
}

/** Groups IPv6 visitors by subnet, as express-rate-limit recommends. */
export const visitorKey = (req, trusted) => ipKeyGenerator(visitorAddress(req, trusted) || "unknown");
