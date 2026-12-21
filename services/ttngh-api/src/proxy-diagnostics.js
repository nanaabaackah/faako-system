/**
 * Temporary diagnostic for choosing TTNGH_TRUSTED_PROXY_CIDRS (audit F-06).
 * Reports only the address of the proxy that connected to the API and the
 * number of forwarded hops. Visitor addresses and header values are never
 * returned. Remove once the trusted proxy range is set and verified.
 */
export function proxyDiagnostic(req) {
  const forwarded = String(req.headers["x-forwarded-for"] || "").split(",").map(value => value.trim()).filter(Boolean);
  if (!forwarded.length) return null; // No proxy hop: the socket address would be the visitor's own.
  const proxyAddress = req.socket?.remoteAddress || "unknown";
  return {
    event: "ttngh_proxy_diagnostic",
    proxyAddress,
    forwardedHops: forwarded.length,
    visitorResolved: req.ip !== proxyAddress,
  };
}
