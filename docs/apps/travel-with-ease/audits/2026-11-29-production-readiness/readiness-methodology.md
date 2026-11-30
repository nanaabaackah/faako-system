# Readiness scoring methodology and independent assessment

Reassessed 30 November 2026 after PR #275 was merged to `develop` at
`f57fe5c008fbfa58c9a2668581e1724fe1b73664`.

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
| Implementation completeness | **84/100** | **High (90%)** | Core public, CMS, enquiry, publication, media, account and draft capabilities are implemented. Confirmed gaps include the consolidated page-first CMS architecture, remaining Contact/modal/taxonomy/STE work and target-runtime HEIC support if HEIC remains an approved format. |
| Engineering and security readiness | **82/100** | **High (85%)** | Required CI, builds, browser suites and isolated PostgreSQL integration are green; strong server-side tenant, permission, session, CSRF, origin and publication controls are present. Confirmed engineering debt includes the large eager CMS bundle/assets, syntax-only API “typecheck” and sitemap generation warning. Proxy topology and production identity-policy values are unverified provider boundaries, not confirmed code failures. |
| Business and UAT readiness | **58/100** | **Medium (55%)** | Several local workflows have acceptance evidence, but the client-facing page-first editorial journey is a confirmed P1 usability deficiency and critical hosted role, enquiry/inbox, publishing and device journeys are not yet accepted. Unrun cases are unverified, not failed. |
| Infrastructure and operational readiness | **62/100** | **Medium-low (50%)** | API and workers report healthy and deployment roles exist. Backup schedule/retention/restore, environment isolation, production Access routing/policies, real notification delivery and trusted proxy-hop behaviour remain unverified at provider boundaries. No shared-storage or provider-misconfiguration failure is alleged without evidence. |
| Production cutover readiness | **25/100** | **High (90%)** | The release is intentionally not cut over. Content promotion, release recording, final backup/restore point, holding-page removal, public `robots`/sitemap verification, sign-off and the `v1.0.0` tag remain scheduled cutover actions. Their pending state does not lower the first two scores. |

### Score basis

| Assessment | Weighted controls and awarded points |
|---|---|
| Implementation completeness | Public journeys and routing 25/25; CMS/editorial coverage 18/25; business workflows 18/20; media/content compatibility 10/15; responsive/accessibility behaviour 13/15. **Total 84/100.** |
| Engineering and security readiness | Security architecture 23/25; data integrity/publication engineering 19/20; automated verification 18/20; maintainability/type safety 10/15; performance/reliability engineering 12/20. **Total 82/100.** |
| Business and UAT readiness | Critical-journey acceptance 10/25; staff role/workflow UAT 10/20; client editorial UAT 8/20; public device/accessibility UAT 15/20; approved content/legal/business scope 15/15. **Total 58/100.** |
| Infrastructure and operational readiness | Service availability/deployment parity 17/20; identity/edge evidence 10/20; database/environment evidence 12/20; notification/worker evidence 13/20; backup/recovery/observability 10/20. **Total 62/100.** |
| Production cutover readiness | Release planning/rollback documentation 10/15; exact candidate and required CI 10/15; production preflight/restore point 5/20; content/deployment promotion 0/20; live verification 0/20; approval/tag/handover 0/10. **Total 25/100.** |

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
