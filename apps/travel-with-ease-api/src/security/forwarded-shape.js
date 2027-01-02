// Evidence for TWE_TRUST_PROXY_HOPS: how many X-Forwarded-For entries reach the
// app on each kind of hostname. Counts and yes/no flags only; never an address.
// CF-Connecting-IP is reported as present or not, and never trusted: the API
// hostnames are not behind Cloudflare, so anyone can send that header there.
export function forwardedShape(req, trustedHops = 0) {
  const forwarded = String(req.headers["x-forwarded-for"] || "");
  const entries = forwarded.split(",").map(part => part.trim()).filter(Boolean).length;
  const hostname = String(req.headers.host || "").toLowerCase().split(":")[0];
  const host = hostname.startsWith("portal") ? "portal" : hostname.includes("api") ? "api" : "other";
  return { host, forwardedEntries: Math.min(entries, 10), cfConnectingIp: Boolean(req.headers["cf-connecting-ip"]),
    realIp: Boolean(req.headers["x-real-ip"]), trustedHops };
}

// Logs each shape at most once an hour, so a busy or hostile client can add at
// most a few dozen lines an hour (three hostname kinds, eleven counts).
export function forwardedShapeLogger({ logger, trustedHops = 0, intervalMs = 60 * 60_000, clock = Date.now }) {
  const seen = new Map();
  return (req, _res, next) => {
    const shape = forwardedShape(req, trustedHops);
    const key = `${shape.host}:${shape.forwardedEntries}:${shape.cfConnectingIp}`;
    const now = clock();
    if (!seen.has(key) || now - seen.get(key) >= intervalMs) {
      seen.set(key, now);
      logger?.info?.({ eventName: "proxy.forwarded_shape", ...shape }, "Forwarded header shape");
    }
    next();
  };
}
