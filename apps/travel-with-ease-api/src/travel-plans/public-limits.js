// Client document routes are limited per private link first. Group travellers
// often share one office, home or mobile-carrier address, so an address-only
// quota lets one traveller (or a proxy hop) block everyone else. The address
// quota remains as a generous ceiling against a single source minting links.
const linkPattern = /^(?:v1|v2|p1|p2)\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\./;
export const CLIENT_LIMIT_WINDOW_MS = 10 * 60_000;
export const CLIENT_CEILING_FACTOR = 10;

export function shareIdFromLink(link) {
  return typeof link === "string" ? linkPattern.exec(link)?.[1] || null : null;
}

export function clientLimits(limiter, perLink, windowMs = CLIENT_LIMIT_WINDOW_MS) {
  return [
    limiter({ limit: perLink * CLIENT_CEILING_FACTOR, windowMs }),
    limiter({
      limit: perLink, windowMs, evictWhenFull: true,
      key: (req) => {
        const shareId = shareIdFromLink(req.body?.link);
        return shareId ? "share:" + shareId : "client:" + (req.ip || "unknown");
      },
    }),
  ];
}
