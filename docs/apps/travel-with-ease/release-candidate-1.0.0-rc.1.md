# TWE 1.0.0-rc.1 — release candidate preparation

Date: 6 December 2026. Status: proposed staging candidate; not approved for production. Freeze feature scope until launch; existing visual and usability defects remain in scope.

## Included
- Public website, package and journal presentation, responsive navigation, consent-controlled analytics and public search.
- Staff CMS, page-first editing, autosave, preview, revisions, publishing and recovery controls.
- Enquiry management, configurable forms, contextual email templates, notifications, private media and Drive/R2 integration.
- Existing JPEG/PNG/WebP normalisation and conservative logo preparation.
- PR #285 search remediation and PR #286 single global search: sidebar on desktop, icon when collapsed, mobile header icon, one dialog and keyboard shortcut. Retain role permissions and search rules.

## Branch review
- Baseline develop: 37172a9a839eee94e516c38e523bd4dba0346931, after squash merge of #286.
- Production baseline main: 1df5e098e716297162af4fd87444b66bc58007f0.
- Before candidate preparation develop was 29 commits ahead and one behind. The main-only commit is the previous promotion merge; reverse three-dot comparison shows no file changes. No distinct main-only source patch needs transplanting.
- Shared sidebar/theme/modal/search icon and UI tests require affected-app CI. The DEV ERP difference is a test fixture expiry changed from a fixed date to a relative future date, not a runtime feature.
- Keep main unchanged during preparation. Recheck branch comparison and mergeability before an authorized production PR; do not rewrite history.

## Pre-promotion UI/UX consistency gate (Phase 1B)

Audit the existing design before making changes; do not redesign approved layouts or add product features. Fix reproducible visual and interaction defects in a focused follow-up PR to develop, then revalidate the exact release candidate before production approval. Prior visual QA is a baseline, not fresh hosted acceptance.

| Area | Acceptance scope |
| --- | --- |
| Public website | All public pages and detail routes, approved typography and white canvas, residual off-palette surfaces, headers/scroll navigation, CTAs, ticket cards, galleries, itinerary, reviews, footer, consent, forms, search and responsive layout. |
| Portal | All existing modules and roles: consistent Faako controls, approved icons (no emojis), theme tokens, light/dark mode, single sidebar search, clickable rows/cards, compact mobile tables, pagination, editor grouping, saved drafts, media selection, Previous/Next, and readable permissions-safe information. |
| Feedback and accessibility | Skeletons for initial content; progress for uploads; pending/disabled actions and saved/error/empty states; focus, keyboard, labels, contrast, reduced motion, dialog dismissal and no overflow. |
| Emails | Actual customer and staff templates: approved brand, logo rendering, mobile layout, legible CTA and no broken assets. Delivery itself remains a mandatory functional gate. |

Reuse existing shared components and existing browser checks; preserve approved copy, branding, routing, role boundaries, data and business rules. No arbitrary new fonts, duplicate controls, unnecessary eyebrows/kickers or explanatory clutter. Verify at 320, 375, 390, 428, 768, 1024 and 1440px where applicable, keyboard/reduced motion and portal light/dark themes; use before/after evidence and affected CI. Record any accepted exception rather than silently close it.

Existing critical journeys (authentication, enquiry delivery, draft persistence, publication/recovery, authorization, production isolation and backup/restore) cannot be waived merely because functional feature work is deferred. Fix verified launch-blocking defects; defer non-critical functional enhancements. No new visual features, schema changes or native image codec upgrades as part of this sweep.

## Deferred after launch
- Sharp version standardisation, shared media package, HEIC/HEIF/AVIF/TIFF support, advanced background cleaning and padding trimming.
- New design concepts and separately scoped functional enhancements; existing visual and usability fixes remain pre-promotion scope. Existing media/branding functionality remains a launch requirement.
- Automated release registration and extended System Health/release-history UX may be deferred only with recorded approval; manual version/tag/deployment evidence remains mandatory.

## Acceptance gates
- Affected CI on exact candidate, staging deployment identity, single-search responsive acceptance and Phase 1B UI/UX consistency gate.
- Real-role authentication/profile persistence, enquiry persistence and actual customer/staff receipt, hosted publication and rollback, existing media/scheduled sync and client content approval.
- Production environment/role/migration/worker isolation preflight, tested recovery, approved-content export and offline validation, target conflict check and explicit import authorization.
- Final synchronized 1.0.0 release build, production smoke and publication marker, explicit holding-page removal approval, then immutable twe-v1.0.0 tag and release notes.

PR #286 passed Faako CI, TWE foundation, TTNGH and Notebook Impact before merge; this is not certification of the new candidate or hosted acceptance. No production code, database, R2 content, configuration, indexing or holding-page state is changed by preparation.

See [software versioning](./software-versioning.md), [release preparation](./release-preparation-2026-11-25.md) and [release checklist](./audits/2026-11-29-production-readiness/release-checklist.md).

## Performance baseline — 2026-12-08

Build evidence: workflow [48153078527](https://github.com/nanaabaackah/faako-system/actions/runs/48153078527), commit `5130ebd` (build passed; browser acceptance subsequently failed on a toast dismissal race). Compared to the November 29 audit, the largest portal JavaScript output declined from 740.54 kB / 215.60 kB gzip to 403.32 kB / 122.94 kB gzip. This is a largest-output comparison, not an initial network transfer or field performance measurement. Other output: shared JS 35.65 kB / 9.70 kB gzip; WebsiteContent 164.15 kB / 46.36 kB gzip; IntakeFormEditor 87.16 kB / 21.91 kB gzip; largest CSS 181.34 kB / 28.48 kB gzip; navy symbol WebP 114.74 kB and gold header WebP 167.19 kB. Retain current route-level dynamic imports and approved imagery.

New provisional build guardrails: static entry dependency graph <= 180,000 gzip bytes; any JS chunk <= 160,000 gzip bytes; any CSS asset <= 40,000 gzip bytes. These limits are intentionally above the recorded output baseline and should be reviewed after fresh CI. They are not Web Vitals targets. Footer enquiry hydration is deferred until idle with a 1-second timeout; the dedicated continuation questionnaire remains immediately hydrated. Verify direct #plan links, validation, Turnstile and confirmed submission in the browser. No changes to API or deployment configuration.

Railway production read-only sample (24h, 1,441 samples per measurement): API memory avg 125 MB/peak 209 MB; notification worker avg 89 MB/peak 168 MB; publication worker avg 71 MB/peak 78 MB (decimal MB). CPU low in the sampled period. These observations exclude the database and do not establish load capacity, worker activation status or billing. No resource caps, scaling, retention, deployments or worker activation changed.

Remaining: measure real hosted public LCP/INP/CLS and request waterfall after release approval; verify CMS cold start and module-switch latency on constrained mobile; inspect oversized logo variants and static image delivery without altering approved artwork; check database/queue latency and load behavior separately. Performance finding TWE-PR-008 remains open pending measurements and regression acceptance.
