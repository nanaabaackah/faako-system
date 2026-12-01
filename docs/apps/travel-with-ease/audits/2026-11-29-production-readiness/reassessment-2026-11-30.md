# Travel With Ease readiness reassessment — 30 November 2026

## Decision

**NOT READY for production launch.**

The application candidate is substantially implemented and its engineering
foundation is strong. The launch remains blocked because production
authentication acceptance, the critical enquiry-and-email journey, hosted
publication/rollback and recovery/environment-isolation evidence have not been
confirmed. An unverified mandatory control blocks launch without being
misreported as a confirmed implementation failure.

The production holding page, intentional `noindex`, pending approved-content
promotion and absent `v1.0.0` tag remain cutover activities. They do not reduce
application or engineering quality.

## Fresh evidence baseline

- Repository: `develop` at `4f5bc0e15352094188f73b625ff5bb8ebe8f6670`.
- Application code baseline: merge `f57fe5c008fbfa58c9a2668581e1724fe1b73664`;
  the later commit changes audit documentation only.
- Required application CI at the code baseline passed lint, typecheck, builds,
  unit tests, guided CMS/browser acceptance, isolated public/workspace browser
  acceptance, synthetic screenshots, isolated PostgreSQL integration,
  monitoring and repository checks.
- Current `develop` monorepo CI and required TWE impact checks are green. The
  expensive foundation job correctly skipped for the documentation-only
  scoring commit.
- Staging and production `/healthz` and `/readyz` returned successful JSON.
- Railway reports four online services in each environment—API, PostgreSQL,
  notification worker and publication worker—with one running replica each,
  zero recent failures, zero active warnings/criticals and no pending changes.
- Staging API and publication worker deploy from `develop`; production API and
  workers deploy from `main`.
- Both portal origins redirect to distinct Cloudflare Access applications. This
  proves perimeter enforcement, not authorised login or role acceptance.
- Staging `twe-publication.json` is present and identifies the current SHA and a
  publication digest. `twe-version.json` remains `0.0.0`, correctly pre-release.
- Staging remains `Disallow: /`. The production holding response remains
  protected by `X-Robots-Tag` and page metadata.
- Both staging sitemap endpoints return HTTP 404. This is a confirmed launch SEO
  engineering deficiency, independent of the intentional production holding
  page.
- Railway backup enumeration returned `INVALID_ARGUMENT`. Both environment
  inventories expose the same database service and volume identifiers. This is
  not proof that data is shared, but environment isolation and recovery remain
  unverified until provider/database identity and a restore drill settle it.

No production mutation, account change, migration, content promotion, email,
enquiry submission, backup restore, holding-page change or release tag was
performed by this audit.

## Recalculated independent scores

| Assessment | Score | Evidence confidence | Result |
|---|---:|---:|---|
| Implementation completeness | **82/100** | High (92%) | Core public, CMS, enquiry, publication, media and staff workflows exist. Confirmed product gaps remain in page-first CMS editing, package taxonomy/filter semantics, modal convergence, Contact hierarchy, media workflow and HEIC support if retained in scope. |
| Engineering and security readiness | **84/100** | High (90%) | Strong server controls and full required application CI are present. The missing sitemap, large eager CMS bundle/assets, syntax-only API typecheck and unresolved trusted-proxy design remain. No critical auth bypass, broad tenant access or secret exposure was found in the reviewed paths. |
| Business and UAT readiness | **57/100** | Medium (58%) | Several local journeys pass browser acceptance, but real staff-role access, the client page-first editorial journey, end-to-end enquiry/inbox delivery and hosted publication remain unaccepted. Unrun cases are unverified, not failed. |
| Infrastructure and operational readiness | **68/100** | Medium (68%) | Both environments and all eight service instances are currently healthy with no provider alerts. Authentication policies/identities, database isolation, backups/restore, real email delivery and proxy-hop behaviour remain unverified. |
| Production cutover readiness | **35/100** | High (92%) | The candidate is traceable and staging publication identity exists. Production promotion, restore point, live public verification, approval, handover and release tag are intentionally not executed. |

### Weighted basis

| Assessment | Awarded points |
|---|---|
| Implementation completeness | Public journeys/routing 24/25; CMS/editorial coverage 15/25; business workflows 18/20; media/content compatibility 11/15; responsive/accessibility behaviour 14/15. |
| Engineering and security readiness | Security architecture 23/25; data integrity/publication engineering 19/20; automated verification 19/20; maintainability/type safety 10/15; performance/reliability engineering 13/20. |
| Business and UAT readiness | Critical journey 10/25; staff role/workflow 8/20; client editorial journey 7/20; public device/accessibility 17/20; approved content/legal/business scope 15/15. |
| Infrastructure and operational readiness | Service availability/deployment parity 20/20; identity/edge evidence 10/20; database/environment evidence 12/20; notification/worker evidence 14/20; backup/recovery/observability 12/20. |
| Production cutover readiness | Planning/rollback documentation 12/15; exact candidate/required CI 15/15; production preflight/restore point 8/20; promotion 0/20; live verification 0/20; approval/tag/handover 0/10. |

The scores are not averaged into a launch score. P0 gates determine the launch
decision.

## Remaining issues

### P0 — launch blocking

| ID | Evidence state | Remaining issue | Required closure evidence |
|---|---|---|---|
| TWE-R-001 | Reported failure; cause unverified | Production staff authentication and provisioning. Cloudflare Access responds, but approved-account/email sign-in failures and the complete Superadmin/Owner/Editor lifecycle have not been resolved and accepted. | Authorised role, denial, renewal, logout, revocation and temporary-authority-removal evidence with safe reason codes. |
| TWE-R-002 | Implemented; hosted acceptance pending | Atomic whole-site publication and rollback. CI and the staging publication marker are green, but the reported revision mismatch, exact hosted snapshot, failed/stale recovery and rollback have not been accepted. | Staging database/job/digest/deployment-marker trace and successful rollback preserving drafts and the previous verified site. |
| TWE-R-003 | Unverified critical workflow | Visitor enquiry through persistence, portal visibility, customer acknowledgement and staff notification. APIs and workers are online, but approved inbox receipt is not proven. | One synthetic staging journey with a single reference, correct portal record, both approved inbox messages, retry/idempotency evidence and no PII leakage. |
| TWE-R-004 | Unverified provider/recovery boundary | Environment isolation, backup schedule/retention and restore. Provider backup enumeration fails and the same volume identifier appears in both environment inventories. | Provider/database identity proof, documented RPO/RTO and retention, reviewed migration/runtime roles and a controlled synthetic restore drill. |

### P1 — implementation, engineering or acceptance

| ID | Evidence state | Remaining issue | Required closure evidence |
|---|---|---|---|
| TWE-R-005 | Confirmed product deficiency | CMS findings 16–19 remain one page-first editorial architecture finding. Selector order is fixed, but copy, images, buttons, shared records and collection choices are not consistently grouped in actual rendered section order. | Website-to-CMS map, page/detail/shared section map, authoritative ownership links, legacy-field disposition, matching preview and desktop/mobile client task evidence. |
| TWE-R-006 | Confirmed product deficiency | Package taxonomy is ambiguous: CMS `category` is unrestricted text, while the public visible filter is generated from and matches `destination`; category only contributes to search text. | Approved taxonomy contract, shared enum/normaliser, editor validation, filter labels/empty states and contract/browser tests. |
| TWE-R-007 | Confirmed consistency deficiency | Overlay systems remain split across shared `ERPModal`, native gallery/cookie dialogs and a custom Masonry lightbox. | Shared interaction semantics/tokens and focus, Escape, backdrop, return-focus, 320px and landscape acceptance. |
| TWE-R-008 | Confirmed product deficiency | Contact still uses a generic published-content layout rather than the approved contact hierarchy and entry-point emphasis. | Approved responsive Contact composition using existing content/components, with accessibility and visual acceptance. |
| TWE-R-009 | Confirmed editorial usability deficiency | Media Library still combines library management, Drive browsing, selection, alt text and upload in one long surface; normal image placement is still separated into a generic “Images & layout” panel. | Explicit picker/management modes and section-local image controls without duplicating records or weakening Superadmin geometry restrictions. |
| TWE-R-010 | Confirmed unsupported capability | HEVC HEIC is recognised but cannot be decoded by the target Sharp/libvips build. | Either target-runtime decode tests and bounded security controls, or an explicit approved JPEG/PNG/WebP-only policy with visible user guidance. |
| TWE-R-011 | Confirmed engineering deficiency | Staging sitemap endpoints return HTTP 404. | Generated sitemap containing only approved public routes, build failure when expected sitemap is absent and cutover verification of robots/canonical/sitemap. |
| TWE-R-012 | Confirmed engineering deficiency | CMS JavaScript, CSS and navigation imagery remain large and editor modules are eagerly bundled. | Code splitting and asset optimisation with before/after transfer, LCP/INP/CLS and CMS interaction measurements. |
| TWE-R-013 | Code state confirmed; provider topology unverified | `trust proxy=false` and IP-keyed throttling may collapse clients behind the real Cloudflare/Railway hop chain; broadly trusting forwarded headers would create spoofing risk. | Bounded trusted-hop design plus distinct-client and spoofed-forwarding-header tests against the real topology. |
| TWE-R-014 | Reported failure; hosted reproduction pending | Session renewal/foreground return and email sign-in reportedly cause logout despite passing local session tests. | Sanitised hosted reason-code trace and desktop/iOS suspension, renewal and draft-preservation acceptance. |
| TWE-R-015 | Implemented; manual acceptance pending | Staff notification content, mobile/inbox rendering and actual provider delivery have not been accepted. | Branded staff template review, plain-text/link safety and approved inbox/provider evidence. |
| TWE-R-016 | Implemented fallback; manual observation unresolved | Closing CTA scroll expansion exists and safely becomes static when layout constraints fail, but the reported missing effect has not been reproduced on target devices. | Target viewport reproduction with non-sensitive state evidence, corrected thresholds if defective, keyboard and reduced-motion acceptance. |
| TWE-R-017 | Implemented; hosted UAT pending | Package hover/touch/keyboard, itinerary entry/exit, theme contrast/no-flash, media batch retry, draft cards and long-editor navigation pass local browser checks but not current hosted device UAT. | Hosted desktop/mobile/keyboard/reduced-motion task evidence. |

### P2 — maintainability and cleanup

| ID | Evidence state | Remaining issue | Required closure evidence |
|---|---|---|---|
| TWE-R-018 | Confirmed engineering debt | API `typecheck` is syntax checking rather than semantic type/contract analysis. | Incremental checked-JS/TypeScript coverage over boundary contracts without weakening existing builds. |
| TWE-R-019 | Inventory unverified | Hosted environment variable names include suspected obsolete or redundant release, database and email-era settings. | Name-only consumer inventory across environments, documented deprecation and removal only after every consumer is proven clear. |

### Production cutover activities — not application defects

1. Record the approved release SHA, content digest, deployment IDs, approvers and
   final database restore point.
2. Promote only approved content, media and configuration through the reviewed
   replay-safe process.
3. Remove the holding page only after explicit launch approval.
4. Verify live HTTPS, redirects, portal protection, enquiry, notifications,
   consent, analytics and the corrected robots/canonical/sitemap output.
5. Create `v1.0.0`, release notes and handover evidence only after acceptance.

## Recommended execution order

1. Resolve and accept production authentication/provisioning.
2. Prove the synthetic critical enquiry and both inbox deliveries on staging.
3. Prove publication snapshot, deployment marker, failure recovery and rollback.
4. Prove environment isolation, backups and controlled restore.
5. Complete the consolidated page-first CMS architecture finding.
6. Correct sitemap generation, taxonomy, media policy, proxy topology and the
   remaining P1 usability/performance work.
7. Run hosted client/device UAT, formal sign-off and the cutover checklist.
