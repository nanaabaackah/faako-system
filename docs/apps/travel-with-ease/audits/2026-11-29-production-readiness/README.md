# Travel With Ease production-readiness audit — 29 November 2026

## Decision

**NOT READY** for the first production release.

The candidate is materially healthier than the 22–24 November audit baseline and the initial 29 November score. The requested whole-site publication contract, manual enquiry capture, bounded Drive batch import, verified-email presentation, sign-out/account-switch controls, persisted theme preference, draft navigation, and the selected package interactions are now implemented and pass local CI. Those improvements do not clear the launch gates. Current production still serves the intentional holding page; no authorised production staff sign-in has been observed; multiple approved accounts and email sign-in are reported to fail; inbox receipt, production publishing, backup restoration, and the critical end-to-end business journey remain unverified.

This is an initial audit and remediation plan. It does not authorise a launch, production mutation, role change, account bootstrap, database migration, content promotion, or removal of the holding page.

## Scope and evidence baseline

- Repository baseline: `origin/develop` at `12f88bcad0c78ddbcb77426dc8e9ea2a28bef206`; `origin/main` at `2e30ec86ae0a534b3e06ddc24a6671dcd92df971`.
- Audit branch: `audit/twe-production-readiness-20261129`, created from refreshed `origin/develop` in an isolated worktree.
- Applications: Astro public site, React/Vite portal, Express API, notification worker, publication worker, PostgreSQL, Drive/R2 media, Cloudflare controls, Railway deployment, and repository release/CI documentation.
- Provider inspection was read-only. Values of secrets and identity subjects were not copied into this report.
- Manual UAT: the 28 observations supplied on 29 November are treated as actual user observations requiring investigation even where automated tests pass.
- Historical scores of staging 84 and production 65 remain historical; they are not carried forward as current evidence.

## Current readiness scores

Checklist completion is not used in these scores.

| Category | Weight | Staging | Production | Current evidence and principal deduction |
|---|---:|---:|---:|---|
| UI/UX and design consistency | 15 | 12 | 7 | Package interaction, draft cards/navigation, account actions and media selection were improved; Contact, modal convergence, CMS grouping and hosted visual acceptance remain open. Production exposes only the holding page. |
| Responsive design and accessibility | 10 | 8 | 6 | Entry/exit itinerary motion, reduced-motion/keyboard fallbacks, touch-safe ticket controls and a safe-area media action bar are covered locally; STE, overlay and hosted device acceptance remain open. |
| Functional completeness | 15 | 12 | 7 | Whole-site publication, idempotent manual enquiries, bounded batch media, account switching and theme preference are implemented; hosted critical journeys, HEIC and remaining information-architecture findings are not accepted. |
| Performance and optimization | 10 | 6 | 5 | Responsive media derivatives exist; CMS JavaScript is now 740.54 kB minified (215.60 kB gzip), a 1.36 MB navigation image ships, and no current production measurements were captured. |
| Security and access control | 15 | 12 | 9 | New mutations remain permissioned, tenant-scoped, CSRF-protected and audited; verified email is minimised. Production identities/policies/MFA and proxy/IP topology still require hosted proof. |
| Infrastructure and reliability | 10 | 7 | 7 | Both environments report healthy API and live workers; backup schedule/restore and environment storage isolation could not be verified. |
| Code quality and maintainability | 10 | 8 | 8 | Focused behavior tests cover the new contracts and all builds/typechecks/lints pass; API “typecheck” remains syntax-only and large portal modules/configuration cleanup remain. |
| SEO and discoverability | 5 | 3 | 1 | Metadata/robots implementation exists; build reports `No pages found` for sitemap generation. Production is intentionally `noindex` behind a holding page. |
| Testing and CI/CD | 5 | 4 | 4 | 404/404 package tests pass and all three builds/typechecks pass; isolated PostgreSQL and current hosted/browser acceptance remain incomplete. |
| Operational and release readiness | 5 | 3 | 2 | Publication scope and inclusion evidence are now explicit locally, but backup restore, inbox receipt, account acceptance, hosted publish and final sign-off are not evidenced. |
| **Total** | **100** | **75** | **56** | Rescored after local remediation. P0 gates override the numerical score. |

Expected post-remediation potential is at least 95 only after every P0/P1 correction is deployed and observed in hosted acceptance. No score increase is pre-awarded.

## Launch-blocking gates

1. **P0 authentication and provisioning:** demonstrate production routing and an authorised Superadmin/Owner/Editor lifecycle, including denial, revocation, renewal, logout and removal of temporary installer authority. Variable presence is not acceptance.
2. **P0 publication integrity:** the atomic all-saved-drafts contract and visible inclusion list now pass local unit/build checks. Still reproduce the reported version mismatch and prove the exact snapshot, deploy marker and rollback in an isolated database and hosted staging before acceptance.
3. **P0 critical journey:** visitor enquiry → persistent reference → portal visibility → correct acknowledgement and staff notification with actual approved inbox receipt.
4. **P0 data protection and recovery:** confirm environment isolation, backup policy, retention and a controlled restore drill; provider backup tooling was unavailable to this audit.
5. **P0 production release control:** safely promote approved content/media/configuration, verify the live release, and remove the holding page only after explicit approval.
6. **P1 media reliability:** implement a single validated format policy, actual target-runtime HEIC decoding, bounded resources, visible skip/failure reasons, retry and batch import before calling mobile-photo support complete.

## Key conclusions

- The codebase has substantive defensive controls: exact Access issuer/audience checks, secure host-only cookies, CSRF tokens, server-side permission/tenant checks, bounded bodies, strict origins, safe error categories, read-only Drive scope, immutable media revisions, and verified publication markers.
- Production portal DNS reaches a separate Cloudflare Access login application and both APIs are healthy. Railway lists only `api.travelwitheasegh.com` as the production API custom domain, so the post-Access portal origin route still needs authorised hosted proof; a second portal service is not currently justified.
- Production does not expose a setup-operator subject. That is correct if initial ownership already completed, and blocking if it did not. A read-only staff inventory and authorised sign-in must decide which case applies.
- Whole-site publication now snapshots every valid saved draft together, exposes the included set before confirmation, and preserves record-scoped publish/unpublish isolation. This is local implementation evidence only; isolated PostgreSQL and hosted deployment/rollback acceptance remain open.
- HEIC metadata recognition is not decoding support. The representative HEVC HEIC fixture was recognised as HEIF by local Sharp/libvips but conversion failed because the compression decoder was not built in.
- Trello is evidence tracking, not proof. Items contradicted by the current manual run must be reopened; implementation and hosted acceptance remain separate states.

## Deliverables in this audit

- [Consolidated findings and 28-item UAT mapping](./consolidated-findings.md)
- [Authentication and secure activation plan](./production-authentication.md)
- [Media compatibility and resource assessment](./media-compatibility.md)
- [Verification ledger, infrastructure, performance, security, CI and cleanup](./verification-ledger.md)
- [Production release, rollback and acceptance checklist](./release-checklist.md)
- [Remediation implementation and rescore](./remediation-progress.md)

## Approved execution order

1. Obtain authorised read-only production account/policy inventory and complete hosted authentication diagnosis.
2. Reproduce and decide the publication contract; protect existing drafts/history and implement the approved atomic scope.
3. Prove the critical enquiry/email journey on staging using synthetic data and the fixed test recipient.
4. Complete the backup/isolation evidence and a controlled restore rehearsal.
5. Implement the consolidated P1 media policy and target-runtime decoder proof.
6. Address the remaining P1/P2 UX, accessibility, performance and SEO findings.
7. Run affected unit, isolated PostgreSQL, browser and hosted acceptance suites.
8. Recalculate scores, record formal sign-off, create the approved v1.0.0 release only at cutover, and retain a tested rollback path.
