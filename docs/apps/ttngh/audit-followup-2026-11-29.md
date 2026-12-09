# TTNGH audit follow-up — 29 November 2026

This follow-up reconciles the 28 November production-readiness, security and cleanup reports with the merged audit work and the current follow-up branch. It does not claim that provider mutations or physical-device checks occurred.

## Resolved in code

| Finding | Current result |
| --- | --- |
| Residual Astro advisories/runtime | TTNGH now pins Astro 7.4.13 and declares Node `>=22.23.4 <23`; its focused GitHub workflow pins Node 22.23.4. A deterministic 26-page build completed under that runtime. |
| Inline CSP allowances | Astro build-time SHA-256 CSP generation replaces `unsafe-inline`. The three remaining inline style attributes and the obsolete header-rewrite integration were removed. Built-page and browser gates reject unsafe allowances, inline style attributes and CSP violations. The response header retains `frame-ancestors 'none'`, which CSP meta tags cannot enforce. |
| Mobile performance evidence | A deterministic 390×844 mobile lab trace is now a required TTNGH CI step and uploaded artifact. Local evidence: LCP 676 ms, CLS 0, one long task, 603,949 transferred bytes and no CSP violations. This is lab evidence, not field Core Web Vitals. |
| Media provider preflight | Added read-only `media:verify`, which checks the registry schema, Drive root and environment-scoped private R2 access without importing, migrating, deleting or publishing. Counts only are printed. |
| Studio dependency findings | Scoped compatible overrides move the Sanity CLI's `js-yaml` to 3.15.2 and deduplicate `smol-toml` at 1.9.1. The current registry audit reports no critical/high TTNGH finding. One moderate CLI-only `minimatch` finding remains because Sanity's current `@oclif/core` requires major 10 while the registry fix is major 11; forcing an incompatible major is intentionally rejected. |
| Dormant payment modules | Retained intentionally as the approved, disabled post-launch foundation. They remain unmounted and fail closed. Activation or removal requires a separate product/finance decision and focused implementation; it is not routine cleanup. |

## Verified staging state

Railway staging contains healthy TTNGH API and database services, a database volume/PITR bucket, and the required Drive/R2 credential variable names. Values were not read. `TTNGH_MEDIA_ENV`, migration approval, sync approval, review approval and Sanity export approval flags are absent, so provider mutations remain fail-closed.

The current connected tooling can inspect staging configuration but cannot execute an operator command in the live staging container. The next authorized operator action after deploying this branch is:

```text
TTNGH_MEDIA_ENV=staging pnpm --filter @faako/ttngh-api media:verify
```

The separate media migration and sync remain explicit, temporary-flag operations. No production or staging database migration, object write or Sanity publication was performed in this follow-up.

## Approval still required

- Secure draft preview/click-to-edit now has a concrete [proposed ADR](../../decisions/ttngh-secure-draft-preview.md). Implementation remains blocked until the preview identity group, access owner, hostname and Cloudflare Access policy are explicitly approved.
- Physical iOS and Android checks still require real devices after preview deployment. Browser coverage and the mobile lab gate do not replace them.
- A real staging media migration, read-only provider verification, small private sync, rights review and Sanity handoff require an operator session and the temporary approval flags documented in [Drive/R2 media operations](drive-r2-media.md).

## Verification completed

- TTNGH website tests: 63/63 passed.
- TTNGH API tests: 66/66 passed with isolated local providers and sockets.
- Astro 7.4.13 deterministic fixture build: 26 pages.
- Built-site metadata, JSON-LD, local destination and CSP checks: passed on all 26 pages.
- Responsive homepage and CSP browser QA: passed at 390, 768 and 1440 px.
- Mobile performance/CSP trace: passed.
- Current registry audit: no critical/high TTNGH finding; one moderate Sanity CLI transitive finding retained pending a supported upstream release.
