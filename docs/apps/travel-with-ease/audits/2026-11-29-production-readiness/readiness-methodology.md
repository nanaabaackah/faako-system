# Readiness scoring methodology and independent assessment

Methodology established 30 November 2026. Current scores and evidence are in the
[30 November reassessment](./reassessment-2026-11-30.md).

## Purpose

This model separates application quality from evidence collection and release
execution. A production holding page, intentional `noindex`, approved-content
promotion awaiting authorisation and an intentionally absent `v1.0.0` tag are
cutover activities. They do not reduce implementation or engineering quality.

The launch decision is not an average. A high score cannot compensate for an
open authentication, security, data-integrity, critical-workflow, publishing,
required-CI or recovery gate.

## Evidence vocabulary

Every assessed control has one of these states:

| State | Meaning | Scoring treatment |
|---|---|---|
| Confirmed pass | The capability was observed at the required boundary. | Earns the applicable credit. |
| Confirmed failure | Reproducible evidence shows the required behaviour is absent or incorrect. | Deduct from the owning assessment and remediate. |
| Implemented, acceptance pending | Source and automated checks support the capability, but its required hosted or manual boundary has not been observed. | Earns implementation/engineering credit; remains incomplete in the acceptance or operational assessment. |
| Unverified | Available evidence cannot establish pass or failure. | Record an evidence gap, not a defect. It may still block launch when the control is mandatory. |
| Intentional pre-launch restriction | A deliberate reversible state prevents premature exposure or release. | Do not deduct from application quality; track only in cutover readiness. |
| Approved deferral / not applicable | Explicitly outside the release scope with an owner and rationale. | Remove from the denominator for that release; never use it to hide a required control. |

Evidence confidence is reported separately from the score. It describes how
much of the assessment was exercised at the required boundary. It is not a
second quality score.

## Independent assessments

The five assessments must not be collapsed into a staging-versus-production
quality score. The first two assess the product and engineering candidate; the
next two assess acceptance and operating evidence; the fifth tracks release
execution.

| Assessment | Score | Evidence confidence | Current assessment |
|---|---:|---:|---|
| Implementation completeness | **82/100** | **High (92%)** | Core public, CMS, enquiry, publication, media, account and draft capabilities are implemented. Confirmed product gaps remain in page-first CMS editing, package taxonomy/filter semantics, modal convergence, Contact hierarchy, media workflow and HEIC support if retained in scope. |
| Engineering and security readiness | **84/100** | **High (90%)** | Required application CI and strong server controls are present. The missing sitemap, large eager CMS bundle/assets, syntax-only API “typecheck” and unresolved trusted-proxy design remain. |
| Business and UAT readiness | **57/100** | **Medium (58%)** | Local browser acceptance is substantial, but real role access, client editorial UAT, the end-to-end enquiry/inbox journey and hosted publication remain unaccepted. |
| Infrastructure and operational readiness | **68/100** | **Medium (68%)** | Both environments and all provider services are currently healthy. Authentication policy, database isolation, backups/restore, real email delivery and trusted proxy-hop behaviour remain unverified. |
| Production cutover readiness | **35/100** | **High (92%)** | The candidate and staging publication are traceable. Production promotion, final restore point, live public verification, sign-off, handover and `v1.0.0` remain intentionally unexecuted. |

### Score basis

| Assessment | Weighted controls and awarded points |
|---|---|
| Implementation completeness | Public journeys/routing 24/25; CMS/editorial coverage 15/25; business workflows 18/20; media/content compatibility 11/15; responsive/accessibility behaviour 14/15. **Total 82/100.** |
| Engineering and security readiness | Security architecture 23/25; data integrity/publication engineering 19/20; automated verification 19/20; maintainability/type safety 10/15; performance/reliability engineering 13/20. **Total 84/100.** |
| Business and UAT readiness | Critical-journey acceptance 10/25; staff role/workflow UAT 8/20; client editorial UAT 7/20; public device/accessibility UAT 17/20; approved content/legal/business scope 15/15. **Total 57/100.** |
| Infrastructure and operational readiness | Service availability/deployment parity 20/20; identity/edge evidence 10/20; database/environment evidence 12/20; notification/worker evidence 14/20; backup/recovery/observability 12/20. **Total 68/100.** |
| Production cutover readiness | Release planning/rollback documentation 12/15; exact candidate and required CI 15/15; production preflight/restore point 8/20; content/deployment promotion 0/20; live verification 0/20; approval/tag/handover 0/10. **Total 35/100.** |

Partial credit represents confirmed lower-bound capability, such as healthy
services or green code-level controls. It does not convert an unverified
mandatory boundary into a pass.

The numerical rubric is: 90–100 ready at the assessed boundary; 80–89
substantially ready with bounded remediation or verification; 70–79 material
work remains; below 70 not ready at that boundary. Scores are evidence-backed
point-in-time assessments, not percentages of Trello checkboxes.

## Finding classification

| Class | Current examples | Effect |
|---|---|---|
| Implementation defect or product deficiency | Consolidated CMS findings 16–19; package taxonomy drift; modal inconsistency; Contact hierarchy; STE reproduction; HEIC decode when claimed as supported. | Reduces implementation completeness. Manual observations remain valid until corrected and re-accepted. |
| Engineering deficiency | Eager CMS bundle and oversized assets; sitemap generation warning; API syntax check labelled as typecheck. | Reduces engineering readiness. |
| Outstanding manual acceptance | Hosted desktop/mobile/keyboard/reduced-motion checks; real role matrix; client editorial journey; inbox receipt; publication marker and rollback observation. | Reduces business/UAT evidence and may block launch; does not by itself prove the implementation is defective. |
| Unverified provider configuration or measurement | Cloudflare Access policy/MFA/identity bindings; Railway database isolation and backup policy; trusted proxy hop chain; deployed email/provider values; production performance measurements. | Reduces infrastructure/operational evidence and blocks a mandatory gate where applicable; record as unverified unless a failure is observed. |
| Intentional pre-launch restriction | Production holding page; production `noindex`; pending approved content promotion; absent `v1.0.0` tag. | Tracked only in production cutover readiness. These are not application-quality defects. |

## CMS editorial architecture correction

Manual UAT findings 16–19 are one consolidated **P1 editorial usability
finding**. Reordering the page selector and sharing that order with the local
demo corrected navigation order only. It did not establish page-first editing.

Closure requires a repository-verified website-to-CMS map covering listing,
detail and shared surfaces; editors ordered by actual rendered sections; copy,
images, links and collection selections grouped with their visible sections;
authoritative ownership and contextual routes for shared content; legacy and
unused-field disposition; matching preview/editor section names; preserved
draft, autosave, revision, permission and atomic publication safeguards; and
desktop/mobile evidence. The presentation layer should change without creating
duplicate records or an unrestricted page builder.

## Launch-blocking gates

The release remains **NOT READY** until all applicable gates have confirmed
evidence:

1. Authentication and authorisation: production route and approved role,
   denial, revocation, renewal, logout and temporary-authority removal.
2. Security: authoritative tenant/permission enforcement, safe sessions,
   origin/CSRF controls, trusted edge topology and no unresolved critical
   vulnerability.
3. Data integrity: migrations, environment identity, publication snapshot,
   idempotency, revisions and rollback preserve approved data.
4. Critical business workflows: visitor enquiry persists, appears correctly in
   the portal and produces the approved customer/staff notifications.
5. Publishing: approved content scope, atomic marker, failed/stale recovery and
   previous-site preservation are demonstrated.
6. Required CI: the exact release candidate passes all required repository,
   browser and isolated-database checks.
7. Recovery: backup policy, retention, isolation and a controlled restore meet
   the approved RPO/RTO.

An unverified mandatory gate blocks launch without being relabelled a confirmed
failure. Cutover begins only after gates and formal approvals are complete.
