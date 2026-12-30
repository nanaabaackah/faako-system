# Travel With Ease progress log

## 2026-12-22 — Travel document redesign (phase 7)

- Quick Access cards, a timeline itinerary, image-led stays, card grids and
  tap-to-call contacts in the shared renderer, so the CMS preview and client link
  stay identical.
- Classic, Editorial and Immersive are distinct themes. Layout follows the
  preview frame through container queries.
- The PDF has Quick Access tiles, per-theme touches, and a one-page,
  two-column contents.

## 2026-12-19 — Document layouts, acknowledgements and delivery actions

- Added a shared Faako travel-document layout contract to the CMS working-draft
  preview and approved client renderer. Classic, Editorial and Immersive now
  change cover composition, typography hierarchy and section treatment rather
  than applying minor colour variations.
- Added desktop/mobile controls to the existing responsive preview modal,
  page-level private-document loading, reduced-motion-aware entrance/image
  motion and a durable browser matrix for 320, 375, 390, 430, 768 and 1440px.
- Corrected Travel Plan list date projection and range formatting. Real dates
  render once as a concise range; genuinely missing dates use one fallback.
- Personalised initial-enquiry and completed-questionnaire acknowledgements from
  allowlisted saved submission data. The two idempotent outbox event types avoid
  duplicate customer/staff messages. Migration 041 is required before rollout.
- Moved the eligible initial Send Travel Pack action into the sticky action bar
  without duplicating the delivery control. Approval, full payment, permissions,
  recipient readiness and document assignments remain authoritative gates.
- Clarified proposal acceptance, decline and change-request confirmation/action
  copy. Reused the existing decision, terms, notification and audit flows.
- Local checks passed: full API 361/361, portal 91/91, web 128/128, isolated
  PostgreSQL 25/25 with restart/logical restore, affected lint/typecheck/builds,
  responsive Chrome matrix, repository security hook and whitespace checks.
  Staging, provider receipt and production promotion are not claimed. Licensed
  Pecita WOFF2 remains an owner-supplied asset blocker.

## 2026-12-19 — Amendment publication repair and modal previews

- Diagnosed the staging amendment-publication 500 as a PostgreSQL runtime-role
  permission failure: immutable revision reads used `FOR SHARE`, which requires
  an update privilege the restricted role intentionally does not have. Removed
  the unnecessary row lock while retaining the locked parent plan and atomic
  publication transaction; the regression now runs explicitly as the runtime
  role.
- Moved staff-triggered website, email, questionnaire, media, rich-text,
  Proposal and Travel Pack previews into one shared responsive Faako dialog.
  The existing dialog lifecycle provides focus containment and restoration,
  Escape/backdrop dismissal and background scroll locking. Passive thumbnails
  and in-editor image placement controls remain inline.
- Tightened shared dropdown and combobox option shrinking and ellipsis behaviour
  without altering stored values or applying global horizontal-overflow masks.
  The isolated fixture now includes unusually long names, email addresses and
  package labels.
- Portal lint/typecheck, shared UI lint/typecheck, production build and all
  90 portal tests passed. Isolated Chrome acceptance passed at 320, 375, 390,
  430, 768 and 1440px with element-level overflow checks, modal Escape/focus
  behaviour and a no-JavaScript public-page check. Hosted staging publication
  remains unverified until the branch is merged and deployed; production was
  not changed.

## 2026-12-18 — Proposal and Travel Pack amendments

- Added private update drafts for previously approved client records, preserving
  the live revision until owner publication or explicit discard.
- Added material proposal change detection and renewed participant acceptance;
  non-material accepted changes retain attributed carry-forward decisions while
  prior decisions remain immutable.
- Added atomic revision-bound link replacement, client update dates and pack
  expiry recalculation. Publication fails closed if required delivery
  configuration is unavailable.
- Added linked proposals after pack generation. Applying an accepted linked
  proposal creates a pack amendment without moving or rewriting its payment
  ledger. The pack retains both the proposal and exact accepted revision so a
  later proposal update cannot silently change its delivery roster.
- Updated the local demo workspace with the same update lifecycle. Isolated
  PostgreSQL 17.11 passed 25/25 across 52 tables and 656 synthetic rows. API
  tests passed 356/356, portal tests 89/89 and web tests 126/127 with one
  intentional skip; affected lint, typecheck and builds also passed. The local
  four-width browser flow passed with JavaScript and no-JavaScript coverage.
- Migration deployment, hosted email/link receipt, remembered verification,
  hosted mobile acceptance and merge remain open. No production action was
  performed.

## 2026-12-13 — Resend delivery webhook foundation

- Added the existing TWE API route `/api/webhooks/resend` with exact raw-body
  Svix signature verification, five-minute freshness enforcement and a strict
  v1.1.0 delivery-event allowlist. Open/click events remain excluded.
- Extended the existing enquiry notification worker to retain separate customer
  and staff Resend IDs as tenant/environment-scoped communication messages in
  the same transaction that completes the outbox job.
- Delivery events are append-only and provider-event-idempotent. Current status
  is reduced from the immutable event timeline, so delivery order cannot rewrite
  history. A signed event racing message persistence receives a temporary
  failure for Resend's retry path; no polling or additional service was added.
- Full API regression passed 290/290; lint, typecheck and production build passed.
  The isolated PostgreSQL 17.11 suite passed 20/20 with restart and exact logical
  restore across 40 tables and 497 synthetic rows.
- Staging webhook receipt/replay acceptance, central email history UI, actionable
  dashboard failures and the remaining Questionnaire, Travel Plan and Staff
  Access sender integrations are not yet claimed complete.

## 2026-12-13 — Enquiry workspace lifecycle

- Added tenant-scoped active/archived filtering, optimistic enquiry correction,
  archive/restore and immutable correction history to the existing Enquiry
  Details workspace; enquiry, questionnaire and Travel Plan statuses remain
  independent.
- Reused the existing permission, CSRF, audit, API client, Faako form/dialog,
  icon, spacing and toast boundaries. No public deployment, customer message or
  production database mutation is triggered by these staff operations.
- Full API regression passed 286/286; portal regression passed 76/76. API and
  portal lint, typecheck and production builds passed, including the portal
  performance budget and repository security hook.
- Questionnaire controls, linked Travel Plan creation, communications/activity
  panels, Resend webhooks and central email history remain subsequent verified
  slices rather than claimed completion.

## 2026-11-08 — Portal structure, isolated workspace and delivery refinements

- Split portal React components, styles and utilities; vertically formatted
  TWE CSS in a separate mechanical commit, preserving unrelated applications.
- Added explicit `dev:twe:workspace` with actual portal components, loopback HTTP
  fixtures, role/reset controls, in-memory drafts/revisions and tutorials.
  No hosted login bypass, real invitations, email, Drive/R2 or publication.
- Replaced homepage services with approved photography and compact editorial
  rows; added shared accessible breadcrumbs for all four detail-page families.
  Preserved hero, package shadows, CTA and enquiry/footer composition.
- Added continuous enquiry-outbox processing, redacted status/error diagnostics,
  graceful shutdown and a staging-only hidden-input handover helper.
- Verified local Chrome at 320/390/768/1440px, including real preview controls,
  autosave, enquiry details, role separation, overflow and no-JavaScript public
  breadcrumbs. Isolated PostgreSQL checks passed, including handover, leases,
  safe diagnostic persistence, restart persistence and logical restoration.
- Public staging readiness returned ready over HTTPS. This does not identify
  the reported email failure or certify deployed code/authenticated modules.
  Railway is not connected here; real queue/provider inspection, worker
  provisioning, test-mailbox receipt and account handover remain pending.
- Current commands, deployment settings, safeguards and rollback:
  A foundation CI keyboard regression also exposed shared SelectField focus
  stealing; the required narrow shared-primitive fix now preserves intentional
  focus across deferred frames, with 10 shared UI tests and stronger browser
  selection/payload checks. No unrelated application source was changed.
  [implementation and operations](./workspace-refinements-2026-11-08.md).
  No production deployment or role change was performed.

## 2026-11-06 — Footer display currency

- Added a global website currency preference using Faako controls and marked
  Astro-rendered package/service amounts. Original GHS remains visible alongside
  indicative conversions; no-JavaScript and provider failures retain GHS.
- Reused precise conversion and cached provider boundaries, with a minimal
  rate-limited read endpoint, validated timestamps, bounded stale fallback and
  correct open/keyed provider request formats. No secrets reach the browser.
- Added unit/HTTP and four-viewport keyboard/touch/browser regression coverage;
  see [display currency operations and scope](./display-currency-2026-11-06.md).
- This is display-only scope approved by the footer request, not activation of
  the deferred estimator, payments or multi-currency business records.

## 2026-11-06 — Package pages, planning guidance and enquiry selection

- Refined listing/detail/homepage package layouts while preserving real published
  content, prices, reference months and all existing package URLs.
- Expanded the dedicated planning process with practical guidance and a clearly
  labelled hypothetical example; the homepage summary remains compact.
- Refined the Services overview and added four published-only service detail
  routes, preserving approved fees/descriptions, image assignments and old anchors.
- Fixed enquiry select state bindings to the existing Faako value callback.
  Added regression coverage for actual choices and mocked submission payloads.
- Focused branch/verification boundaries and rollback notes:
  [package and process refinement](./packages-process-refinement-2026-11-06.md).
- No shared-component, API, authentication or database changes. Local code is
  updated; hosted deployment and authenticated acceptance are not implied.

## 2026-11-06 — Demo retirement and repository sweep

- Retired public demo routes, simulated portal sessions, staging demo submissions
  and unused prototypes/styles. Approved content and private CMS previews remain.
- Moved workspace fixtures out of application source; browser tests exercise the
  real API client with isolated HTTP responses.
- Pruned six stale worktree registrations and removed the fully merged
  Drive-preview worktree. Preserved unmerged Paystack and unrelated local edits.
- Untracked installed dependencies and generated Astro caches without deleting
  installed files; added repository hygiene gates to CI.
- Updated the root README inventory, architecture, commands, feature statuses,
  environments and release safeguards. See the
  [cleanup inventory and recovery notes](./repository-cleanup-2026-11-06.md).
- This is local cleanup, not production deployment or authenticated acceptance.

## 2026-11-04 — CMS roles, imagery, activity and responsive navigation

- Focused branch `feat/twe-cms-roles-imagery-activity` from develop
  `358ad9732a4948ef5a8d35150e5f4fef570650c7`; unrelated edits preserved.
- Added Superadmin-only Owner/Editor role changes, role-aware invitations,
  last-active-Owner serialisation, session/grant/invitation revocation and
  immutable role history. Reviewed identity-bound handover command added;
  real accounts have not been converted.
- Added supported image slots, desktop/mobile crops, gallery ordering and shared
  CTA/footer placement drafts, with tenant/media validation and artifact/revision
  preservation. Drive imports require no manual licence evidence.
- Added filtered/paginated business/security activity, responsive history views
  and diagnostic tables. Five high-use mobile shortcuts plus accessible full
  drawer and collapsible desktop sidebar retain role filtering.
- Updated root README, security/design/implementation status and client guide;
  operating and recovery details are in the
  [CMS extension runbook](./cms-access-imagery-activity-2026-11-04.md).
- Local verification passed: TWE lint/type/build; API 110, portal 16, website 39,
  shared UI 8 and isolated PostgreSQL 10 tests. The database drill includes
  migration, runtime grants, concurrent last-Owner changes, role/session/grant
  revocation, handover, image references/artifacts, restart and logical restore.
- Chrome passed CMS management, existing content demos/onboarding and actual
  private Astro image previews at 320/390/768/1440. Public-site regression
  includes no-JavaScript content and axe checks. Synthetic fixtures only.
- Registry/manifests, whitespace and workspace secret scan passed. Remote CI,
  merge SHA and authenticated staging acceptance remain separate evidence.
  No production deployment or real account handover is implied.

## 2026-11-03 — Develop release preparation

- Created `feat/twe-cms-website-release-2026-11-03` from refreshed
  `origin/develop` (`65bc1634fb913fbf1ba02d06a374792dd0653470`) in an isolated
  worktree; regular-worktree edits and unrelated applications remain untouched.
- Included the approved public content/design and CMS changes described below.
  Preserved develop's shared UI, authentication, hosting and dependency baseline;
  the lockfile adds only the pinned publication-worker dependency graph.
- Release checks: TWE lint/type/build passed; API 107, portal 15, website 39,
  shared UI 8 and isolated PostgreSQL 6 tests passed. Frozen installation,
  registry/manifests and workspace secret scan passed. Browser acceptance and
  remote CI are release gates, not implied by these unit-test results.
- Migration 012 must precede the hosted runtime. Actual provider publication,
  initial recovery baseline, authenticated staging UAT and production acceptance
  remain pending as documented in the CMS runtime runbook. This PR targets
  develop only; no main promotion or production certification is implied.

## 2026-11-03 — CMS implementation and portal control correction

- Added serialized 1.2-second autosave with expected-version conflict protection,
  lost-response reconciliation, explicit Save Draft and durable save states.
- Added actual private Astro preview jobs and protected assets, ten-minute expiry,
  read-only/noindex policy, viewport controls and desktop/mobile editing layouts.
- Added approved-company-copy loading, per-record collection publication and
  exact live-body persistence. Never-published drafts no longer withdraw the
  approved baseline; individual publication requires an accepted whole-collection
  baseline before it can safely preserve siblings.
- Added migration 012, deploy/verify publication states, pinned official Wrangler
  worker, private R2 artifact archive, shared-project staging recovery and an
  initial acceptance command. Enabled hosted notification executable only behind
  its explicit gate and full database preflight. No real provider mutation ran.
- Implemented the final brief's explicit Superadmin application permissions,
  retaining MFA/session/CSRF/audit/tenant isolation and provider-secret boundaries.
- Client requested collections stay under Content: removed newly added separate
  Packages/Journal/Tips/Footprint sidebar entries. Fixed nested borders on inputs,
  comboboxes and hidden native selects; one visible field boundary and keyboard
  focus remain. No unrelated shared-control behaviour was changed.
- Final API suite: 107 passed, zero failed after baseline-preservation changes.
  Isolated PostgreSQL migration/runtime/restore tests also pass (six tests,
  evidence twe-isolated-pg17-MiY2UR). Portal suite: 15 passed, zero failed,
  including menu grouping and autosave regressions. API/portal lint/type checks,
  portal production build and scoped whitespace checks pass.
- Actual Astro private-preview Chrome check passed 320/390/768/1440, screenshots
  twe-private-preview-browser-MShejP. Current portal Chrome checks pass at all four
  widths, including autosave, Content navigation, single borders and focus;
  screenshots twe-content-demo-058NF4. These are local/synthetic checks, not UAT.
- Portal JS bundle is 465.94 kB / 137.26 kB gzip; CSS 147.51 kB / 23.11 kB gzip.
  The approved-copy loader accounts for additional public copy in the staff-only
  bundle; provider tooling is backend-only, not shipped to the public website.
- Root README, editing guide, implementation/status indices and
  cms-runtime-2026-11-03.md updated. Historical observations remain dated evidence.
- User confirmed twe-concierge: develop staging preview/main production;
  twe-portal is not a content-publication target. Remote-history fetch approval
  was declined: no branch switch, commit, push, merge or deployment performed.
  Local edits are in the regular worktree. The broader launch brief is incomplete;
  remaining implementation/provider acceptance is explicit in the runtime guide.

## 2026-11-02 — Continuous mobile closing photograph

- Restored cover sizing across the single shared enquiry/footer wrapper. Mobile
  uses the approved 1920×3413 Zanzibar portrait; desktop retains its assigned image.
- Retrieved two further approved Kenya Drive images (elephants and lakeside
  hippos), converted to metadata-free responsive WebP, and assigned them to
  service imagery, Kenya package/gallery, founder article gallery and local demo.
- Current checks pass: 39 website tests, lint, 89-file Astro type check, build,
  and Chrome checks across eight routes at 320/390/768/1440px. See design-qa.md.
- Changes are present in the regular local worktree and mirrored to the focused
  worktree. Not pushed or deployed. CMS autosave, actual-layout draft previews
  and publishing automation remain a separate outstanding implementation scope.

## 2026-11-02 — Selected Journey Chapters and public controls

- Implemented selected concept 3 below the original hero: agency introduction,
  real photographic service links and concise process. Refined Services, About,
  Packages, Journal and Tips, preserving the supplied device CTA/footer scene.
- Added approved Drive photography as responsive metadata-free WebPs, with
  provenance and byte totals in journey-chapters-2026-11-02.md.
- Incorporated later steering for smaller Journal cards with overlay metadata,
  rounded photos/cards, soft elevation and fewer decorative dividers.
- Fixed duplicated field borders/padding, widened search, shortened filters and
  made dropdown panels solid cream. Borders are lighter, not darker.
- Added persistent all-page navigation with centred 25px rounded scroll state
  and supplied pin; preserved mobile Menu, keyboard and no-JavaScript paths.
- Checks are recorded in the website design-qa.md; no hosted release or broader
  product completion is claimed. Standard dev ports are reserved for the user;
  agent-only visual verification uses the isolated worktree on port 4339.

## 2026-11-01 — Local startup and next design review

- Reproduced the root generic dev failure: 17 persistent tasks exceed Turbo's
  default concurrency of 10. Raised the root command limit to 20, without
  changing individual app startup contracts. Recommend the TWE-only dev shortcut
  on a laptop; the whole-repository command starts unrelated applications.
- Confirmed the normal worktree TWE website and portal respond with HTTP 200 and
  the local API health endpoint responds successfully. Sandbox port/watcher
  restrictions are not reported as application failures.
- Removed the redundant Home menu entry; the labelled brand link still returns
  home. The current hero and supplied mockup CTA remain unchanged.
- Reviewing below-hero and inner-page design against fresh Flyward captures and
  additional approved Drive photographs. Visual alternatives are not yet an
  implemented redesign, deployment or completed accessibility audit.

## 2026-11-01 — Supplied-content integration and shared native enquiry

- Re-read the complete final launch prompt and all eight PDF pages. Recorded
  explicit approvals restoring legal footer identifiers and reviewed price/
  booking terms; originals and credentials are not committed.
- Added four CMS package records and dedicated listing/details; integer GHS tiers,
  reference months, unique slugs, occasion/group filters, itinerary disclosures,
  galleries and published relationships. User steering limits image-overlay
  cards to title, subtitle and price; full terms stay on details.
- Replaced public filler with supplied About, service fees, process, FAQ and
  commercial copy; added factual privacy/cookie information. Journal exposes the
  supplied founder story and Zanzibar itinerary; three Tips derive from approved
  booking copy. No invented clients, testimonials, hotel names or prices.
- Added 21 supplied countries with exact/approximate/lower-bound visit wording,
  Natural Earth small-country points and neutral public totals. Source
  classifications remain separate; no 29-country sum or fabricated agency trips.
  Preserved the user's existing 80% map width and shortened attribution.
- All public pages share the enquiry/footer scene without duplicating the home
  slot. Mobile alone contains the portrait background to avoid the heavy crop.
  Added page photography/editorial layouts and 16px bordered Faako controls.
  Approved mockups, hero and footer reveal are retained.
- Implemented short first-contact intake, classification/consent, exact-Origin/
  rate/honeypot checks, idempotent local/SQL persistence and transactional outbox.
  Added hosted Turnstile verification, client widget and CSP support. Real keys
  and actual provider receipt remain pending, not bypassed.
- All three builds/lint and Astro type check passed; website 36 tests, API 90
  tests and portal 9 tests passed before the final Turnstile addition. Its six
  focused endpoint/verification tests passed. Isolated PostgreSQL passed five
  tests plus restart/restore (20 tables, 148 synthetic rows). Final browser and
  post-integration regression results must be appended, not assumed.
- Updated root README, source decisions, completion status, client guide and
  Turnstile setup. Source changes are mirrored into the regular worktree;
  unrelated applications/private env files are preserved.
- Full intake branches, package/tier context, autosave, protected Astro previews,
  independent publication, expanded Superadmin policy, hosted automation, demo
  retirement and real staging acceptance remain open. No push/deployment claimed.

## 2026-11-01 — README synchronisation and completion audit

- Audited the new incremental completion brief against latest develop, preserving
  the approved homepage and unrelated uncommitted work. Root README now lists
  38 workspace members, TWE responsibilities, commands, environments, status and
  release/recovery links; existing unrelated application documentation is retained.
- Added a feature-by-feature implementation/acceptance matrix and recorded gaps
  in Packages, Tips, advanced Journal, native enquiries, autosave, actual Astro
  previews, independent records, Superadmin policy and hosted automation. No
  unimplemented feature is labelled complete and no permission grant was changed.
- Updated documentation index, architecture precedence, environment contract,
  readiness checklist and phased completion plan to remove stale active claims
  about mandatory separate portal hosting, PostgreSQL 17 and blocked production
  API startup. Worker activation remains separately gated in executable code.
- Recorded non-mutating hosted HTTPS checks: staging website/API health 200,
  both portal roots 302, production website 200, production API timeout and both
  publication markers 404. No authenticated/provider delivery/restore/UAT or
  deployed-SHA acceptance is claimed. Latest TWE develop CI evidence is linked.
- This is the audit/documentation slice, not completion of the feature brief;
  no deployment, database mutation, enquiry, email, Trello change or production
  promotion was performed.
- Added three automated documentation checks for manifest inventory, repository
  links/heading anchors and documented PNPM scripts; all passed. The new test
  lint, workspace manifest validation and whitespace checks passed.

## 2026-10-31 — PR 125 browser image-loading regression

- Fixed the redesign acceptance test to scroll each lazy-loaded How it works
  image into view before decoding it, rather than decoding off-screen images
  whose requests may not have started. Decode failures still fail the check and
  now identify the image URL. No application behaviour or CI gates were changed.
- Website lint/build and the complete six-width Chrome acceptance passed,
  including accessibility, reduced-motion and no-JavaScript checks.

## 2026-10-31 — Centred mobile Overview and themed Account module

- Centred Overview between equal-width, permission-filtered navigation groups.
  Its raised gold button and 32px icon are larger than other actions; all seven
  Owner modules retain at least 44px touch targets at 320px. Desktop order stays
  unchanged and keyboard order follows the visible mobile order.
- Styled Account with navy/gold summary, shared role pill, responsive access and
  security panels, and the shared text-then-icon sign-out action. Preserved the
  existing sign-out confirmation, identity-provider boundaries and tutorial target.
  No account editing, privileges or authentication behaviour was introduced.

## 2026-10-31 — User-selected footer and How it works photographs

- Assigned the supplied `b7e55…` antelope photo to footers and the enquiry
  background. Contact-page CMS imagery remains independent;
  the device-mockup CTA and existing hero/package/journal photos are unchanged.
- Assigned `IMG_3328` and `12bacbf0…` to the first two How it works steps on
  the homepage and demo. Removed the mistakenly added services/About gallery;
  the Services page and its publication status are otherwise unchanged.
- Added 480/960/1440px metadata-free portrait derivatives for responsive loading;
  original full-resolution conversions and supplied JPEGs remain untouched.
  CSS stays external. No offers, prices, captions or business claims were added.
- Kept a single continuous photo behind the enquiry and transparent footer,
  without restarting/cropping a second image at the footer boundary. Reduced
  total scene height by removing the detached heading area and footer map.
  No fixed/parallax background was introduced. The 716px
  source cannot gain real detail through enlargement. The signature
  shares the gutter colour without opacity fading, and the gutter has four edges.
- Moved the enquiry heading and actions inside the cream enquiry card, above
  the guidance in its left column, with the real demo form in the right column.
  The card stacks on mobile. Kept the user's footer-footprint removal;
  the main page map remains. Updated checks to assert these new requirements.
- Verification: website build/lint/type checks and all 30 website tests passed;
  Chrome checks passed at 320/375/390/768/1024/1440px with axe, reduced motion
  and no-JavaScript coverage. Checked the two-column card, one shared background,
  How it works photo placement and absent footer map. Security gates passed.

## 2026-10-31 — Public brand cleanup and email-type selector

- Removed private business identifiers and street address from public/demo copy,
  review drafts, source summary and email branding; contact channels retained.
- Added Faako email-type dropdown with independent enquiry and staff-invitation
  drafts, previews and approval. Invitation delivery/activation remains unchanged.
- Added additive migration 011, endpoint compatibility and type/tenant/permission
  tests. See [scope, checks and operator caveats](./public-brand-and-template-options-2026-10-31.md).

## 2026-10-31 — Drive photographs, full-width maps and initial privacy popup

- Reviewed additional Kenya/Zanzibar Drive images and incorporated four optimized,
  metadata-stripped photographs with source hashes; supplied mockup CTA retained.
- Enlarged homepage, standalone and footer footprint maps into full-width rows.
- Compacted footer brand/navigation/contact arrangement and spacing, preserving
  touch targets, legal controls, photographic scene and final gutter.
- Replaced the initial consent banner with the same accessible modal preferences
  popup; close/Escape do not imply consent and analytics remains opt-in.
- New release branch collects the existing unmerged TWE/required shared UI work.
  [Scope, provenance, checks and rollback](./drive-images-map-consent-release-2026-10-31.md).

## 2026-10-31 — Typography, consent and portal templates

- Added self-hosted Bonheur Royale signature and Montserrat 800 headings, with licences.
- Journey cards have one full-card link, restrained hover and reduced-motion support.
- Privacy preferences use a native accessible dialog; footer map panel is transparent.
- Moved the email preview out of the public demo into Owner-only Templates.
- Added plain-text copy editing, unsent preview, draft save and explicit activation,
  optimistic locking, audit events, additive migration 010 and restricted runtime grants.
- Existing test-mail routing and queued delivery payloads remain unchanged.
- Verification and operator notes: [template/brand handoff](./email-templates-and-brand-polish.md).

## 2026-10-31 — Drive/R2 sync implementation

- Mirrored TTNGH's configuration shape without copying its secrets or resources.
- Added read-only configured-folder imports, immutable source revision reuse,
  bounded downloads and re-encoding, media permission/CSRF enforcement and audit.
- Added nullable provenance migration 009; existing media grants stay unchanged.
- Connected CMS controls and an explicitly simulated no-network demo flow.
- Published images now include large/responsive derivatives; contact imagery also
  feeds the standalone footer. Original mockup CTA is unchanged.
- Live Railway configuration/import verification remains pending; see
  [Drive/R2 runbook](./drive-r2-sync.md).

## 2026-10-30 — Correct Flyward reference interpretation

- Restored the supplied mockup CTA; no captions or substitute travel-photo row.
- Matched centred hero/navigation, photographic journey panels, staggered
  cream process sections, journal/FAQ proportions and shared-image footer.
- Footer stays 100% wide on entry; end-of-page scrolling reveals the light
  gutter. No layout resizing, scroll hijacking or reduced-motion animation.
- Six-width keyboard, touch, no-JavaScript, map/form and WCAG checks pass.
- Kept unrelated dirty workspace edits, API publication fix and staff skeletons.
- [Reference decisions, checks and rollback](./reference-correction-2026-10-30.md).

## 2026-10-30 — Editorial website redesign

- Follow-up: shared Faako skeletons added to portal and website asynchronous states.
  Matching staging publication lock privilege defect corrected without expanded DB
  grants; restricted-role integration is a required CI gate before staging release.

- Isolated from develop after PR #119; preserved the dirty main workspace.
- Shared cinematic hero/enquiry, cream functional map, original travel-photo CTA,
  light footer/signature, responsive editorial styles and keyboard menu fixes.
- Six-width Chrome/axe/no-JS + mocked staging submissions passed. API 64, portal 6,
  web 22, shared UI 8 tests passed; isolated PostgreSQL integration passed.
- Hosted redesign release not claimed: production API `/readyz` returned 502;
  staff UAT/provider deployments and native enquiries remain open.
- Details, configuration and rollback: [redesign release record](./editorial-redesign-2026-10-30.md).

## 2026-10-30 — Production Google tag configuration

- Set the approved `G-GVJ2HGT6YN` stream as the production public-site default,
  using the existing shared loader instead of adding a duplicate tag snippet.
- Retained the published-privacy and consent gates, Do Not Track and no-analytics
  demos/portal. Copied production IDs cannot track local/staging visits.
- Added configuration tests and browser assertions for the actual tag URL, one
  initialization/page view, withdrawal and Do Not Track. Google requests are
  intercepted in testing; hosted receipt requires deployment and a published notice.
- Verification: two stream-configuration tests, seven shared analytics tests,
  web lint/type checks and Chrome acceptance at all four target widths pass.

## 2026-10-30 — Branded acknowledgement, content publication and demos

- Reconciled company details against the supplied Faako onboarding intake.
- Added Modern Concierge HTML/plain-text acknowledgement and corrected routing:
  local/staging to testing only; production to customer with notifications CC.
- Pinned payload construction uses the tenant-scoped saved enquiry. Preserved
  durable retries; incompatible historic payloads fail closed.
- Added social icons, the automatic-message footer, public WhatsApp/back-to-top
  controls, cookie preferences, journal article routes and approved map projections.
- Added portal article/country editors, company/policy starter drafts and the same
  controls in demos. Demo cookie choices use separate storage; no analytics loads.
- Lint/type checks, API/portal/web tests, content validation and isolated PostgreSQL
  pass locally. The earlier ENOSPC failure was resolved after disk space became
  available. Database publication tests cover journal/map save, publish, unpublish
  and cross-tenant denial, plus restart and logical restore.
- Chrome website/email and portal demo checks pass at 320/390/768/1440px, including
  the expandable email preview, independent demo consent and no-JavaScript article
  rendering. CI retains synthetic screenshots for review. No live template email sent.
- Embedded CMS output is 371.96 kB JS / 112.99 kB gzip and 142.26 kB CSS /
  21.98 kB gzip. Versus the onboarding baseline, JS grows about 8.43 kB gzip for
  the content editors and starter copy; country geometry is excluded from its bundle.
- Hosted verification, policy/legal approval, TIDS recognition-stamp evidence,
  native intake recreation and automated invitation email remain outstanding.

## 2026-10-30 — Clarified notification To and CC

- Supersedes the earlier recipient-redirection policy: preserve the intended To
  recipient and add the environment mailbox as CC. Non-production To addresses
  remain explicitly allowlisted. Delivery validates pinned To/CC and rejects BCC.
- Added mocked tests and updated the email configuration runbook. No live email
  was sent for this change. Invitation email automation remains unimplemented.

## 2026-10-30 — Onboarding merge repair and notification routing

- Pinned the foundation CI runner to Ubuntu 24.04: the installed Playwright
  1.58.2 cannot install Chromium dependencies on Ubuntu 26.04. All browser
  assertions and quality gates remain enabled; remote rerun is required.

- Restored activation, installer invitations, Account settings, module tour targets
  and tutorial footer removed by the develop merge in PR #117. Preserved the newer
  staging-demo routing and messaging.
- Enforced environment-specific Resend notification recipients, added routing tests
  and an explicit non-production single-email test command.
- Fixed staging demo file delivery falling through to a second HTTP response;
  regression tests assert that the server records no response errors.
- TWE lint, portal tests, 63 API tests and the four-width onboarding browser check
  passed locally. Resend accepted one labelled testing-mailbox message; inbox
  receipt remains user verification. PR checks must pass before merge.
- See [email test flow](./email-test-flow.md). Live email receipt and hosted
  Google/MFA onboarding acceptance remain separately verified release gates.

## 2026-10-29 — Activation invitations and guided workspace onboarding

- Added reviewed-installer initial Owner invitations, Owner-issued Editor
  invitations, same-origin activation confirmation, revocation and staff audit UI.
- Added tenant/user-scoped PostgreSQL tutorial progress with optimistic revisions,
  permission-filtered definitions, footer preferences and an opt-in shared guide.
- Added account/session settings and real module targets without auto-editing,
  publishing, customer-record mutations or frontend authorisation authority.
- Added additive migrations, scoped runtime grants, API/DB/browser tests and
  [setup/reuse/acceptance documentation](./workspace-onboarding.md).
- Local verification is not hosted acceptance. Installer configuration and
  staging Google/MFA/user acceptance remain operator-reviewed release gates.

## 2026-10-27 — Actionable pre-deploy configuration diagnostics

- Replaced misleading generic configuration failures with allowlisted reason codes
  and corrective messages naming settings, never their values.
- Added subprocess coverage for deployment log output and credential redaction,
  including malformed URLs, approval, endpoint, role and TLS configuration.
- Preserved migration, tenant, role and TLS guards. No hosted database changed.

## 2026-10-27 — Controlled API pre-deploy database setup

- Added a hosted-only pre-deploy command with explicit environment approval,
  distinct runtime/migration users and first-time initialisation consent.
- Reused transactional SQL migration history; added idempotent organisation
  provisioning with audit and explicit grants to an existing restricted runtime role.
- Runtime readiness is checked after migration. No hosted database or Railway
  setting changed during implementation; see the [setup runbook](./predeploy-migrations-2026-10-27.md).

## 2026-10-26 — Approved initial public content and database compatibility

- Recorded approval of existing copy/photography; hosted builds can use the reviewed
  bundled homepage snapshot. Missing business/legal pages stay unpublished and hidden
  from navigation; explicit CMS snapshots retain precedence and fail closed.
- Removed exact PostgreSQL 17 startup pin; report actual server major and retain
  identity, runtime-role and migration verification. Add safe failure code to messages.
- See [release scope and remaining limitations](./public-release-2026-10-26.md).

## 2026-10-25 — Hosted API startup guard correction

- Removed the unconditional production API block; both hosted environments
  require a database-verified receipt bound to their exact environment and adapters.
- Removed release SHA from general startup requirements. Publishing still requires
  the reviewed SHA; database, Access, role and tenant protections remain enforced.
- API lint and 44 unit tests pass. No live MFA, database or release acceptance is
  implied. Background workers remain separately gated.
- See [startup and TLS handoff](./hosted-startup-2026-10-25.md).

## 2026-10-24 — Verified staging API startup

- Implemented staging-only startup after mandatory PostgreSQL/Access configuration
  preflight. A process-local receipt binds verified persistence to the actual
  repository/session adapters and exact scope/configuration at application creation.
- Production and background-worker guards remain intact. No environment bypass,
  bearer fallback, automatic migration or staff provisioning added.
- API lint and all 43 tests passed; see [activation handoff](./staging-activation-2026-10-24.md).
- No deployment or live configuration changes. Railway 502 cause is not confirmed
  without startup logs; production login is user-reported, not verified by this change.

## 2026-10-23 — PostgreSQL 17 and staging DNS verification

- PostgreSQL 17.11 installation completed; isolated migration/auth/tenant tests,
  restart persistence and logical restore passed (16 tables, 63 synthetic rows).
  Temporary cluster stopped; existing databases and PostgreSQL 16 linking preserved.
- Public portal DNS and unauthenticated Cloudflare Access login redirect verified.
  Both authoritative nameservers returned NXDOMAIN for the supplied staging API host.
  No authenticated login or MFA-policy verification is claimed.
- Updated the hosting handoff with evidence. API hosted activation remains gated;
  no deployment, live configuration change or staff bootstrap performed.

## 2026-10-23 — Hosted staff portal preparation

- Added a separate Access-protected portal server using existing API dependencies,
  a fixed-upstream same-origin proxy and explicit staff route/method allowlist.
  Preserved scoped cookies, CSRF, request IDs and authoritative API permissions;
  blocked redirects, arbitrary destinations, oversized bodies and caching.
- Added Railway wrapper scripts, empty same-origin frontend configuration and a
  hosted build guard against cross-origin API URLs. Public Astro hosting unchanged.
- Added a read-only hosted preflight for environment/tenant identity, PostgreSQL 17,
  runtime role flags and exact migration inventory. It is not an activation bypass.
- Final API suite passed 42/42, including proxy and preflight tests. Portal
  staging-configured build, lint, typecheck and existing test pass. A hosted build
  with a cross-origin API URL correctly fails closed. PostgreSQL 17
  installation/verification is recorded separately.
- Follow [hosting preparation](./portal-hosting-preparation-2026-10-23.md) for setup.
  API hosted-startup guard remains active. No deploy, commit/push, real bootstrap,
  hosted settings, private environment file or Trello state changes.

## 2026-10-23 — User-supplied Google tag configuration verified

- The requested stream was already configured in the local web environment. Kept the existing shared consent-controlled loader; no duplicate inline tag or private-portal tracking added, and no private environment values committed.
- Local development-mode static build passes and contains the requested measurement ID in exactly one analytics configuration element, without an eagerly loaded external Google script.
- Shared analytics tests pass 7/7 (consent, withdrawal, Do Not Track, sanitized page views and deduplication). Web tests pass 4/5; the unrelated homepage assertion still expects `/brand/primary.png`, which the current layout does not render. No branding changes made for this task.
- Updated setup status and build-time configuration instructions. No deployment or live Google receipt verification performed; hosting configuration and post-deployment verification remain required.

## 2026-10-23 — Cloudflare Access and separate platform authority

- User requested Access/independent MFA and `platform_admin`; supplied Access AUD
  was explicitly confirmed as production, not staging. No private `.env` edits.
- Added RS256/JWKS verification, audience-bound PostgreSQL sessions, replayed
  exchange rejection, central permissions and additive migration 006. Preserved
  CSRF, short cookies, revocation, shared audit/security contracts and startup guard.
- Added reviewed bootstrap command (not run for a real identity), staged Editor
  provisioning, Owner activation, audited read-only support grants (max 30 minutes),
  scoped diagnostics/security events and controlled session revocation.
- Added protected System Administration and staff-access UI; business publishing
  now explicitly requires Owner permission. Platform authority does not imply
  business access or any provider/account ownership.
- API tests 38/38, API/portal lint and portal build pass. PostgreSQL 16 disposable
  compatibility/restart/restore check passed (16 tables, 63 rows). PostgreSQL 17
  release verification remains pending; the unchanged runner rejects version 16.
- Full acceptance remains blocked on distinct staging Access configuration,
  reviewed hosted proxy, real MFA/recovery/logout checks and target-version database
  tests. No staging-login screenshots or production readiness claimed.
- See [Access decision and runbook](./access-platform-admin-2026-10-23.md).
  No commit, push, deployment, real bootstrap or Trello state change.

## 2026-10-23 — Approved media, branding and discovery follow-up

- Processed 48 supplied photos into 44 unique image sets (four exact duplicates),
  preserving originals privately. Recorded hashes, proposed alt text, people/
  consent review and metadata removal in `media-source-inventory.json`.
- Added two approved photographs to the local editorial homepage via four static
  responsive WebPs; no Drive hotlinks or new hydration. Published CMS selections
  remain authoritative. Other business content remains labelled as a preview.
- Imported official primary logo, symbol favicons and three 1200×630 sharing
  cards; added page-specific metadata and selected-CMS-image sharing crops.
- Web build, five web tests, Astro check, web/API lint and 33 API tests pass.
  Chrome checks at 320/768/1440px pass for reflow, photos, mobile navigation,
  favicon and mocked analytics consent/DNT/withdrawal/deduplication.
- Updated existing TWE-009/TWE-007 with evidence comments only; checklist/list
  states preserved. See the follow-up document for external verification gaps.
- No commit, push, deployment, live collection or production DNS change.

## 2026-10-22 — Prompt 04 local placeholder review shell

- User confirmed approved business assets/copy are unavailable and requested
  placeholders. Replaced the local homepage's abstract globe, unsupported portal/
  offline claims and exposed estimator with an editorial review composition.
  Estimator source is preserved, not extended. No fabricated offers or images.
- Added labelled image spaces, honest unpublished-content routes, mobile navigation
  with Escape/focus return and no-JS links, the official shared Faako attribution,
  a privacy link in the consent notice and focus return to cookie settings.
- Reused `@faako/ui` via a workspace dependency; no new external library. Its
  AppBottomBar renders statically using its existing context default and explicit
  business name. It is not hydrated and no duplicate logo/attribution is created.
- Hosted builds without a publication snapshot now fail closed. Local review
  content is noindex and is not approved legal copy, an offer or a working enquiry.
- Component decision (seven-question standard): the image placeholder supports
  explicit review without false photography; there is no equivalent app component;
  native figure/caption suffices; text labels supply the fallback; it adds no
  hydration or image bytes; no licence/dependency burden; visible content gaps
  make review more truthful. The footer wrapper reuses existing shared behaviour,
  is necessary for Astro's React integration, uses server rendering, adds no
  interaction burden and avoids duplicated branding. CSS and native menu events
  avoid an animation/menu library. Existing typography is retained pending approval.
- Build, Astro checks and static route tests verified in this slice; browser results
  and remaining MVP work must be distinguished from full release acceptance.
- Actual Chrome/Playwright checks passed at 320/768/1440px: no horizontal overflow,
  menu open/Escape/focus return, consent persistence and withdrawal, a single shared
  attribution link, no-JS mobile navigation and no page-script errors. Mobile and
  desktop screenshots were inspected; local evidence is `/private/tmp/twe-review-320.png`,
  `twe-review-768.png` and `twe-review-1440.png` (same directory). These dev-server
  screenshots include Astro's developer toolbar, which is not in the production build.
  This is not screen-reader, performance, live analytics or full-MVP acceptance.
- Install initially rewrote unrelated lock resolutions; those generated changes
  and tracked dependency-link changes were reverted. The retained lockfile change
  is only the TWE web workspace's shared UI link. No unrelated app source changed.

## 2026-10-22 — Prompt 04 prerequisite verification

- Accepted the supplied MVP implementation scope, preserving Astro/React/Express/
  PostgreSQL boundaries and the prohibition on unapproved commits/pushes/deploys.
- Began from clean `feat/twe-foundation-login-flows` at `ae5ccbff3`; TTNGH untouched.
- Ran real PostgreSQL integration and corrected a restart harness output-pipe hang.
  The final drill verified five migrations, one-use Remember me flow persistence,
  CMS/media/auth/job constraints and restart/restore integrity for 15 tables and
  49 synthetic rows. Full evidence and remaining gates are in the foundation record.
- API lint and whitespace checks pass. No hosted resources, email deliveries,
  browser verification, staging URLs or MVP completion claimed in this checkpoint.
- Reviewed the public layout, consent notice and existing shared footer, fields
  and loading exports for subsequent UI reuse. Requested approved imagery,
  package/contact/WhatsApp and legal content; do not invent missing business data.
- No Trello card was marked complete: local database evidence does not complete
  TWE-005/017/022 or the dependent MVP delivery cards.

## 2026-10-21 — Prompt 03 private-media API integration

- Connected the existing media routes/service to API startup behind staff
  sessions and CSRF-protected mutations. Missing storage remains unavailable;
  partial configuration and storage without PostgreSQL fail startup.
- Added TWE-only media preflight headers and server-only R2 variable names to
  the example environment file. No shared package or unrelated application changed.
- Fixed replacement-upload concurrency accounting before asynchronous lookup.
- Added synthetic image, configuration, cleanup, concurrency and HTTP access
  tests. No live bucket, provider or shared database was used.
- Verification: API tests 26/26 pass with permitted local loopback access;
  API lint, typecheck, build (syntax checks) and whitespace checks pass.
  Real PostgreSQL/R2 integration and browser acceptance are not verified here.
- Prompt 03 is still in progress; media UI, publishing and hosted acceptance
  remain outstanding. No deployment or external task-status update performed.

## 2026-10-11 — Prompt 02 repository audit and implementation plan

- Completed a source-backed public/API/portal and relevant shared-package review
  under verified Trello task TWE-016. Read-only Trello discovery verified the
  TWE-001–026 task identities; no cards were modified or marked complete.
- Added `repository-audit-2026-10-11.md`: current/target architecture, complete MVP
  gap matrix, public/portal assessment, API changes, minimal data model, numbered
  security risks, staging requirements, external-resource verification limits,
  technical options and approvals. Referenced official Ghana Act 843/DPC guidance
  while distinguishing engineering measures from legal/client sign-off.
- Added `implementation-plan.md`: detailed independently testable slices in only
  Prompt 03 (foundation/infrastructure/staging) and Prompt 04 (complete MVP/release
  readiness), with existing Trello IDs, affected files, dependencies, steps,
  acceptance, tests, security/docs, effort and risk. Estimate: 40–62 engineering
  person-days, excluding approval waits and additional UAT remediation.
- Added the project documentation index `README.md`; linked the plan from the
  existing architecture, roadmap and security documentation without replacing
  prior decisions or audit evidence.
- Captured and inspected nine fresh local screenshots under
  `audits/2026-10-11/screenshots/`. Browser API calls were intercepted with synthetic
  canonical responses. Reproduced estimator render failure and false empty portal
  inbox; no customer records or real access credentials used.
- Isolated memory/API probes verified HTML malformed-JSON errors, replacement of
  incoming request IDs, impossible-date acceptance and enquiry failure when the
  currency service fails. Normal production startup still refuses deployment;
  the lower-level app factory's weaker guard is separately recorded.
- Build, lint and typecheck passed for all three TWE workspaces. Web and portal
  tests each passed 1/1. API initially passed 4/6 under sandbox restrictions, then
  passed 6/6 after permitted loopback rerun. These limited tests do not establish
  MVP readiness or comprehensive type/accessibility/security coverage.
- App registry and workspace-manifest checks passed. Project-registry check
  exited successfully with its existing unrelated REEBS Water metadata warning;
  no unrelated metadata was changed. No fresh full-monorepo or advisory scan was
  claimed. Documentation links and whitespace were checked before handoff.
- Branch remained `feat/reebs-water-modules-stabilization`; scoped TWE source
  comparison with local develop was empty. Existing dirty documentation was
  preserved. No product changes, dependency install, database migration, external
  write, commit, push or deploy. Existing local servers were left untouched.

## 2026-10-11 — Standards alignment, documentation only

- Extended the existing standard to govern Astro public content, React staff
  administration and Express backend work, including the seven-question
  component/dependency rule, testing, release acceptance and Trello/GitHub/Dev ERP
  responsibilities. No new implementation backlog was created.
- Added local/staging/production isolation requirements and a recommended
  feature branch → develop/staging → reviewed main/production mapping. CI branch
  triggers were inspected; external hosting hooks and branch protection were not
  verified. Deployment mapping requires confirmation, not automatic adoption.
- Resolved scope ambiguity between historical architecture and October launch
  baseline, the roadmap's illustrative glow/background effects and visual rules,
  an overly narrow React Bits allowlist, misleading generated imagery exceptions,
  and a blanket approval gate. Corrected the reflow/zoom test wording.
- Recorded that `APP_ENV=staging` currently bypasses the production-only startup
  guard and retains file persistence/development-token authentication. Staging
  and production remain blocked pending reviewed deployed adapters/configuration;
  staging no-index handling is not implemented.
- Retained the prior screenshot audit. Existing concerns remain: decorative hero,
  repeated kickers/cards, mobile navigation, contrast and unsupported deferred
  claims; raw API-envelope consumption affects estimator and portal lead loading.
- Updated `design-engineering-standard.md`, `env.md`, `security.md`,
  `architecture.md` and the audit's historical-status note alongside this log.
- Approval items: typography/imagery/content, dependent visual proposals,
  estimator scope, staff authentication, hosting/environment costs and mappings,
  backup/rollback ownership, client scope/legal acceptance and production releases.
- Preserved existing work on `feat/reebs-water-modules-stabilization`; no branch
  switch, application/shared-package changes, installation, commit, push or deploy.

### Inspection and verification

Inspected the existing standard, `architecture.md`, `roadmap.md`, `env.md`,
`security.md`, `implementation-notes.md`, this log, the October solution roadmap
and `audits/2026-10-10/visual-audit.md`; repository `AGENTS.md`,
`.github/workflows/monorepo-ci.yml` and `docs/platform/pre-deploy-checklist.md`;
web `src/pages/index.astro`, `src/layouts/BaseLayout.astro` and
`src/components/Estimator.jsx`; portal `src/App.jsx`; API `src/server.js` and
`src/app.js`; and `packages/api-client/src/request.ts` response handling.
Web/portal/API paths are relative to their respective `apps/travel-with-ease-*`
workspaces. Branch/status checks established the pre-existing dirty worktree.
Validation: documentation relative-link checks and `git diff --check`; no fresh
browser audit or application tests were required or claimed for this docs-only
alignment. Prior test results below remain dated historical results.

## 2026-10-10 — Design and engineering standards audit

- Audited the rendered public website at desktop and mobile sizes against the
  October 2026 solution roadmap; evidence is stored under
  `audits/2026-10-10/screenshots/`.
- Added the proposed public-site design and frontend engineering standard,
  covering typography, colour, spacing, editorial layout, licensed imagery,
  navigation, buttons, forms, responsive behaviour, motion, React Bits limits,
  accessibility and performance gates.
- Recorded a prioritised visual change plan, trade-offs and approval decisions
  in `audits/2026-10-10/visual-audit.md`.
- Confirmed a P0 estimator failure: the API success response is consumed in raw
  envelope mode, so the component formats an undefined value as `BigInt` and
  unmounts after the estimate action. This was documented but not repaired.
- Recorded the scope conflict between the visible estimator/client-portal
  claims and the October baseline, which defers those capabilities.
- No website, portal, API or shared-package implementation was changed.

## 2026-09-27 — Phase 0 and Phase 1 foundation

- Audited monorepo application boundaries, shared packages, API conventions, security, finance, offline and documentation standards.
- Recorded architecture, ERD, module map, data classification, threats, integrations, offline policy, environment contract, decisions and roadmap.
- Added Astro public storefront, React/Vite agent lead dashboard and Express API workspaces.
- Added precise currency conversion/provider/cache foundations and Phase 1 inquiry persistence boundary.
- Added the initial PostgreSQL migration and local-development repository adapter.
- Added unit, API and static-output checks.

### Verification

- Travel With Ease web, portal and API focused lint, typecheck, test and build checks pass.
- Root `pnpm lint` passes (31/31 tasks; existing warnings remain in other applications).
- Root `pnpm typecheck` passes (18/18 tasks).
- Root `pnpm build` passes (14/14 tasks).
- Root `pnpm test` completes 22 of 24 tasks before the existing REEBS Portal TCP test fails; the REEBS suite reports 493/494 passing and `versioned auth preflight reaches the compatibility handler` fails because its test server does not expose a TCP address. The failure reproduces when that unchanged workspace is run alone with loopback access and is outside this change set.
- Registry integrity, workspace-manifest validation and `git diff --check` pass.
## 2026-10-22 — Staff login assistance

- Added opt-in Remember me with the existing one-hour server expiry, persisted through the one-use OIDC flow (migration 005).
- Added password recovery and account-creation panels with optional validated provider links and explicit unconfigured guidance.
- Preserved provisioned-staff-only access: provider account creation does not grant a role. No local password authentication or public staff registration was introduced.
- Added tests for invalid/duplicate preferences, session versus persistent cookie attributes, and invalid provider links. Live provider configuration and end-to-end recovery/enrollment remain blocked on provider selection.
