# TTNGH secure draft preview

Date: 29 November 2026

Apps affected: TTNGH website and Sanity Studio

Status: **Proposed — explicit architecture and access-owner approval required before implementation**

## Context

The public TTNGH site is a static Astro build that reads only published Sanity content. This is the correct production boundary, but it cannot provide authenticated draft preview or click-to-edit. Exposing a draft perspective or a read token in the public build would disclose unpublished content. Repository rules also prohibit inventing a new authentication or session model without an approved roadmap.

## Proposed decision

Keep the production site static and unchanged. Create a separately deployed Astro SSR preview surface only after this decision is approved, with all of the following controls:

1. A dedicated preview hostname protected by an approved identity-aware access layer. Cloudflare Access is the preferred host gate because the public site already uses Cloudflare; approved organisational identities and an access owner must be recorded before launch.
2. A server-only, read-only Sanity token scoped to the TTNGH project and dataset. No token is exposed through `PUBLIC_*`, HTML, browser JavaScript, logs or analytics.
3. A signed, short-lived preview-enable exchange initiated from the authenticated Sanity Studio Presentation tool. The server validates the signature, allowed return path, expiry and host before setting a secure, HTTP-only, same-site preview cookie.
4. Draft perspective and stega/click-to-edit metadata only when both the host identity and signed preview session are valid. Anonymous, expired or malformed requests return no draft data.
5. `Cache-Control: private, no-store`, `X-Robots-Tag: noindex, nofollow, noarchive`, canonical links to production, no sitemap entry and no analytics on every preview response.
6. Separate preview credentials, deployment, logs and rollback from production. The production Cloudflare Pages build continues to query only published content.
7. Automated tests for anonymous denial, token/cookie expiry, open redirects, cross-host requests, cache separation, draft leakage, noindex headers and preview disable/logout.

## Alternatives considered

- Query drafts from the static public build: rejected because a browser-readable token or public draft endpoint would leak unpublished content.
- Use an unprotected branch preview URL: rejected because `noindex` is not authentication.
- Replace Sanity authentication or the production application session model: rejected as unnecessary and outside the approved boundary.
- Review drafts only inside document forms: retained as the safe current behaviour until the proposal is approved.

## Consequences

This adds a separately operated SSR surface and an identity/access responsibility. It does not migrate the public site, change public URLs, replace Sanity authentication or authorize draft access by itself. Implementation may begin only after the preview access owner, allowed identity group, hostname and Cloudflare Access policy are approved.

## Security and data impact

Unpublished content remains server-side and access-controlled. Preview traffic is non-indexable, non-cacheable and excluded from analytics. A compromised preview token is bounded by identity enforcement, signature validation and short expiry. Revocation consists of disabling the preview deployment/access policy and rotating the read/signing tokens; production remains independently deployable.
