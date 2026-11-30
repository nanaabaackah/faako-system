# Remediation implementation and rescore

## Outcome

The former **75 staging / 56 production** rescore is superseded by the
[independent readiness assessment](./readiness-methodology.md). Application
quality is now assessed separately from business acceptance, provider evidence
and production cutover. The release decision remains **NOT READY** because
mandatory authentication, real email receipt, recovery, hosted publication and
critical-journey evidence remain open.

No provider configuration, production data, role binding, deployment, migration or holding-page state was changed during this remediation.

## Implemented and locally verified

| Area | Result | Acceptance boundary |
|---|---|---|
| Whole-site publication | One publish request snapshots every valid saved draft, uses the published revision as fallback, records the exact included set and keeps record-level publish/unpublish isolated. The portal shows the included sections before confirmation. | Unit/build evidence is green. Isolated PostgreSQL, hosted deploy-marker and rollback acceptance remain open. |
| Manual enquiries | Authorised staff can record channel, traveller contact and summary through a strict tenant-scoped, CSRF-protected, audited, idempotent mutation. No customer email/outbox job is created. | API/UI tests pass. Real database and hosted role acceptance remain open. |
| Drive batch import | Staff can select up to ten images, supply per-file alternative text, receive imported/unchanged/failed results and retry only failed files from a sticky safe-area action bar. | Mixed-result unit/UI tests pass. HEIC decoding is not claimed. |
| Staff identity and account actions | Verified Access/invitation email is presented without exposing raw identity-provider claims; sign-out is in portal navigation; activation supports a fixed-path account switch. | Local auth/privacy tests pass. Provider routing and all real roles remain open. |
| Appearance | TWE now reuses the shared persisted system/light/dark preference contract with portal token overrides and operating-system change handling. | Build/typecheck pass. Hosted no-flash and full contrast review remain open. |
| Content workflow | Primary Publish opens validated confirmation; drafts have saved-version cards and resume actions; bottom previous/next uses the existing dirty guard. | Source/behavior tests pass. Hosted long-form editor acceptance remains open. |
| Package experience | Mouse hover can flip ticket cards without removing touch/keyboard controls; redundant detail action is removed; itinerary entries animate in/out more slowly while reduced-motion, keyboard and server HTML stay visible. | Public build and 105-test suite pass. Hosted visual/device acceptance remains open. |

## Verification evidence

- API: **252/252 tests passed**, build passed, syntax typecheck passed, lint passed.
- Portal: **47/47 tests passed**, production build passed, semantic TypeScript check passed, lint passed with three pre-existing warnings in untouched files.
- Public web: **105/105 tests passed**, production build passed, Astro check returned 0 diagnostics, lint passed.
- Diff hygiene: `git diff --check` passed.
- Isolated PostgreSQL: the initial local audit run lacked `TWE_TEST_PG_BIN`;
  the later required PR #275 foundation workflow passed its isolated PostgreSQL
  integration stage. This is CI database evidence, not provider backup/restore
  or hosted publication acceptance.
- Public build: still warns that no sitemap pages were generated without the approved production site/cutover configuration; SEO acceptance remains open.
- Portal bundle in the regular installed workspace is approximately 740.54 kB JavaScript (215.60 kB gzip), 199.41 kB CSS (31.38 kB gzip), plus the existing 1.36 MB navigation PNG. Performance remediation remains open.

## Findings intentionally left open

- Production Access policies, approved identities, MFA, invitation binding, renewal, denial, revocation and post-Access routing.
- Hosted five-minute/email-sign-in session failure reproduction.
- Staging visitor enquiry through database, portal, Resend and both approved inboxes.
- Backup schedule, retention, environment isolation and controlled restore drill.
- Real target-runtime HEVC/HEIC decode support; JPEG, PNG and WebP remain the validated formats.
- Trusted Cloudflare/Railway proxy-hop and per-client rate-limit proof.
- Contact redesign, modal convergence, content/placement information architecture, STE reproduction, package taxonomy and staff-template inbox acceptance.
- Sitemap generation, Web Vitals and bundle/asset optimisation remain engineering
  work or measurement gaps.
- Approved content promotion, holding-page removal and `v1.0.0` sign-off remain
  intentional production cutover activities. The recovery rehearsal remains a
  mandatory operational gate.

## Score rationale

Working local functionality, safer operator workflows, behaviour tests and
green required CI contribute to implementation and engineering readiness.
Unobserved hosted journeys reduce business/UAT or infrastructure evidence; they
are not automatically labelled implementation failures. The intentional
holding page, `noindex`, pending content promotion and absent release tag are
tracked only as cutover activities. Numerical scores do not override a P0 gate.
