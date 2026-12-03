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
| Appearance | TWE now reuses the shared persisted system/light/dark preference contract with portal token overrides and operating-system change handling. Remaining template, activity, media, publication, enquiry and account surfaces use shared dark tokens; active navigation has no coloured left border. | Build/typecheck pass. Desktop route/state review and 390 px mobile dark-mode surface scan pass. Hosted no-flash and real-device acceptance remain open. |
| Content workflow | Primary Publish opens validated confirmation; drafts have saved-version cards and resume actions; bottom previous/next uses the existing dirty guard. | Source/behavior tests pass. Hosted long-form editor acceptance remains open. |
| Package experience | Mouse hover can flip ticket cards without removing touch/keyboard controls; redundant detail action is removed; itinerary entries animate in/out more slowly while reduced-motion, keyboard and server HTML stay visible. | Public build and 105-test suite pass. Hosted visual/device acceptance remains open. |
| Profile, identity and information visibility | Profile & Settings persists names, preferred display name, telephone, private normalized photograph and appearance. Navigation, staff and activity use readable names and stable references. Owner/Editor API responses omit internal identity, publication, revision and audit identifiers; Superadmin technical details remain collapsed. | Focused API/privacy, full portal unit and isolated PostgreSQL suites pass. Migration deployment, real-role direct-API checks, cross-device persistence and hosted visual acceptance remain open. |

## Verification evidence

- API: **257/257 tests passed**, build passed, semantic checked-JS contract typecheck passed, lint passed.
- Portal: **52/52 tests passed**, production build passed, semantic TypeScript check passed, lint passed with three known warnings.
- Public web: **109/109 tests passed**, production build passed, Astro check returned 0 diagnostics, lint passed with one known hook warning.
- Diff hygiene: `git diff --check` passed.
- Isolated PostgreSQL 17: **16/16 checks passed**, including migration 023,
  tenant scope, profile/session persistence, publication integrity and a
  private logical restore. No existing database was modified. This is database
  engineering evidence, not provider backup/restore or hosted publication
  acceptance.
- Public build: still warns that no sitemap pages were generated without the approved production site/cutover configuration; SEO acceptance remains open.
- Portal initial JavaScript is approximately 389.14 kB minified (118.73 kB gzip), plus the existing 266.60 kB and 1.36 MB navigation PNGs. Performance remediation remains open.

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
