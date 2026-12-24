// Explicit, source-controlled deployment deferrals. Do not infer these from a
// missing _redirects file or optional monitoring: deployed apps must fail closed.
// TTNGH's deferral was removed on 24 Dec 2026: its Cloudflare project serves
// production. Add an entry only for an app whose hosting is not configured yet.
const cloudflareDeferrals = [];

export function getCloudflareDeferral({ name, dir }) {
  return cloudflareDeferrals.find((entry) => entry.packageName === name && entry.dir === dir)?.reason ?? null;
}
