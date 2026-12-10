# Travel With Ease production-readiness audit — 29 November 2026

> Historical decision record. The repository later registered `twe-v1.0.0` at
> `7e1a1a8b63af0df521be7bfe26813d71ad9b88c9` on 9 December 2026. That tag does
> not retroactively satisfy the hosted authentication, publication, email or
> recovery evidence that was absent from this audit. Use
> [the 1.0.0 release record](../../release-1.0.0.md) and the current patch notes
> for release history; retain the gates below until separately evidenced.

## Decision

**NOT READY** for the first production release.

The candidate is materially healthier than the 22–24 November audit baseline and the initial 29 November score. The requested whole-site publication contract, manual enquiry capture, bounded Drive batch import, verified-email presentation, sign-out/account-switch controls, persisted theme preference, draft navigation, and the selected package interactions are now implemented and pass required CI. Those improvements do not clear the launch gates. No authorised production staff sign-in has been observed; multiple approved accounts and email sign-in are reported to fail; inbox receipt, hosted publishing and rollback, backup restoration, and the critical end-to-end business journey remain unverified. The intentional production holding page is a cutover control, not an application-quality failure.

This is an initial audit and remediation plan. It does not authorise a launch, production mutation, role change, account bootstrap, database migration, content promotion, or removal of the holding page.

## Scope and evidence baseline

- Repository baseline: `origin/develop` at `12f88bcad0c78ddbcb77426dc8e9ea2a28bef206`; `origin/main` at `2e30ec86ae0a534b3e06ddc24a6671dcd92df971`.
- Audit branch: `audit/twe-production-readiness-20261129`, created from refreshed `origin/develop` in an isolated worktree.
- Applications: Astro public site, React/Vite portal, Express API, notification worker, publication worker, PostgreSQL, Drive/R2 media, Cloudflare controls, Railway deployment, and repository release/CI documentation.
- Provider inspection was read-only. Values of secrets and identity subjects were not copied into this report.
- Manual UAT: the 28 observations supplied on 29 November are treated as actual user observations requiring investigation even where automated tests pass.
- Historical scores of staging 84 and production 65 remain historical; they are not carried forward as current evidence.

## Current readiness assessment

The [3 December remediation reassessment](./reassessment-2026-12-03.md) supersedes the
earlier point-in-time scores. It applies the
[independent scoring methodology](./readiness-methodology.md) without mixing
application quality, evidence gaps and intentional cutover state:

| Assessment | Score | Evidence confidence |
|---|---:|---:|
| Implementation completeness | **97/100** | High (97%) |
| Engineering and security readiness | **94/100** | High (96%) |
| Business and UAT readiness | **72/100** | Medium-high (72%) |
| Infrastructure and operational readiness | **75/100** | High (85%) |
| Production cutover readiness | **35/100** | High (94%) |

These scores are independent and are not averaged into a launch score. The
holding page, intentional `noindex`, pending approved content promotion and
absence of the `v1.0.0` tag affect cutover readiness only. Confirmed failures,
implemented-but-unaccepted capabilities and unverified provider configuration
are recorded as different evidence states. P0 gates still override every score.

## Launch-blocking gates

1. **P0 authentication and provisioning:** demonstrate production routing and an authorised Superadmin/Owner/Editor lifecycle, including denial, revocation, renewal, logout and removal of temporary installer authority. Variable presence is not acceptance.
2. **P0 publication integrity:** the atomic all-saved-drafts contract, visible inclusion list and required isolated PostgreSQL CI now pass. Still reproduce the reported version mismatch and prove the exact snapshot, deploy marker and rollback in hosted staging before acceptance.
3. **P0 critical journey:** visitor enquiry → persistent reference → portal visibility → correct acknowledgement and staff notification with actual approved inbox receipt.
4. **P0 data protection and recovery:** distinct environment volumes and current schedules are confirmed; approve RPO/RTO and complete a controlled restore drill.
5. **P0 production release control:** safely promote approved content/media/configuration, verify the live release, and remove the holding page only after explicit approval.
6. **P1 media reliability:** JPEG/PNG/WebP is the explicit bounded v1 policy; retain visible failure/retry behaviour and do not claim HEIC/HEIF support.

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
- [Readiness scoring methodology and independent assessment](./readiness-methodology.md)
- [30 November evidence refresh and remaining issues](./reassessment-2026-11-30.md)
- [1 December remediation reassessment and remaining gates](./reassessment-2026-12-01.md)
- [3 December remediation reassessment, scores and remaining gates](./reassessment-2026-12-03.md)
- [1 December hosted environment-name inventory](./environment-name-inventory-2026-12-01.md)

## Approved execution order

1. Obtain authorised read-only production account/policy inventory and complete hosted authentication diagnosis.
2. Reproduce and decide the publication contract; protect existing drafts/history and implement the approved atomic scope.
3. Prove the critical enquiry/email journey on staging using synthetic data and the fixed test recipient.
4. Complete the backup/isolation evidence and a controlled restore rehearsal.
5. Implement the consolidated P1 media policy and target-runtime decoder proof.
6. Address the remaining P1/P2 UX, accessibility, performance and SEO findings.
7. Run affected unit, isolated PostgreSQL, browser and hosted acceptance suites.
8. Recalculate scores, record formal sign-off, create the approved v1.0.0 release only at cutover, and retain a tested rollback path.
