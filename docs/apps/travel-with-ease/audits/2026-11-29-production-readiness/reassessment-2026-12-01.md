# Travel With Ease readiness reassessment — 1 December 2026

## Decision

**NOT READY for production launch.**

The source candidate is materially closer to launch and the confirmed local
implementation defects from the 30 November reassessment have been remediated.
The launch decision remains blocked by unaccepted hosted authentication,
enquiry/email delivery, publication/rollback and restore workflows. Those are
unverified mandatory gates, not confirmed application failures.

The production holding page, intentional `noindex`, pending approved-content
promotion and absent `v1.0.0` tag remain production cutover activities. They do
not reduce the application or engineering scores.

## Independent scores

| Assessment | Score | Evidence confidence | Change |
|---|---:|---:|---|
| Implementation completeness | **94/100** | High (94%) | Up from 82. Page-first CMS mapping, taxonomy, Contact, overlay semantics, media modes and the explicit format policy are implemented. Client acceptance of the complete editorial journey remains outstanding. |
| Engineering and security readiness | **91/100** | High (93%) | Up from 84. Sitemap generation, route splitting, bounded proxy configuration/tests and incremental semantic type checking are implemented. Hosted proxy topology and field performance measurements remain open. |
| Business and UAT readiness | **65/100** | Medium (64%) | Up from 57. Local CMS/public visual acceptance is stronger, including Contact and closing CTA evidence. Real role, inbox, provider and hosted-device acceptance remains unrun. |
| Infrastructure and operational readiness | **75/100** | High (82%) | Up from 68. Railway now confirms distinct environment volume instances and current backup schedules. Restore, identity, email and exact proxy-hop acceptance remain open. |
| Production cutover readiness | **35/100** | High (94%) | Unchanged. Promotion, live verification, approval, tag and handover are intentionally not executed. |

The scores are not averaged into a launch score. Any unaccepted P0 gate keeps
the decision at **NOT READY**.

## Fresh verified evidence

- Public web: Astro typecheck reports 0 errors/warnings/hints; lint and build
  pass; 106/106 tests pass.
- API: lint and incremental strict checked-JS contract typecheck pass; 254/254
  tests pass, including Access, tenant/permission, publication, media, enquiry,
  notification and bounded proxy tests.
- Portal: typecheck passes; lint has 0 errors and three pre-existing warnings;
  52/52 tests and production build pass.
- Portal initial JavaScript is 387.79 kB minified/118.49 kB gzip. Website
  Content is a separate 159.11 kB/44.75 kB gzip chunk and Intake is a separate
  86.94 kB/21.82 kB gzip chunk. The existing navigation PNGs remain 266.60 kB
  and 1,362.83 kB.
- Desktop local visual acceptance confirms the Contact hierarchy, mail link,
  enquiry target and no horizontal overflow. The heading regression found in
  visual review was corrected from an unintended 16px to 86.4px desktop
  display typography.
- Closing CTA browser evidence changes from a clipped inset frame to
  `inset(0%)` through scroll. Reduced-motion uses an unclipped static layout.
- Portal light/dark visual review shows a filled active navigation state with
  no coloured left border.
- Railway name-only inventory confirms environment-specific API and worker
  placement and documents seven obsolete/non-consumed names without exposing
  values.
- Railway confirms staging and production use different volume-instance IDs.
  Staging has six current daily backups. Production has current daily, weekly
  and monthly backups. Backup existence and environment separation are now
  confirmed; restore ability is not.

## Findings disposition

### Remediated in this candidate

| ID | Disposition | Evidence |
|---|---|---|
| TWE-R-005 | Implemented; client UAT pending | Declarative website-to-CMS map, public page order, exact homepage section order, shared authoritative ownership links, section-local copy/image controls, legacy Travel Tips disposition and autosave-safe page navigation. |
| TWE-R-006 | Implemented | Public/editor taxonomy now uses destination, approved occasion values and group suitability. The unrestricted legacy category is no longer editable or used as a public filter/search axis. |
| TWE-R-007 | Implemented locally | Cookie/gallery/lightbox surfaces share backdrop, radius, control and focus tokens; existing focus, Escape, backdrop and return-focus behaviour is retained. |
| TWE-R-008 | Implemented and visually verified | Dedicated responsive Contact composition with prominent hierarchy, direct contact links and clear enquiry entry. The invalid typography token found during acceptance was corrected. |
| TWE-R-009 | Implemented | Selection mode is a focused approved-library picker; Drive/upload/archive/replacement remain management-only. Image controls are section-local and the detached generic Page image panel is removed. |
| TWE-R-010 | Policy closed | V1 intentionally accepts JPEG/PNG/WebP only, up to 8 MiB and existing decoded-pixel bounds. HEIC/HEIF is explicitly rejected with export-as-JPEG guidance; no decode support is claimed. |
| TWE-R-011 | Implemented; hosted deploy check pending | Staging generates a sitemap even while non-indexable; production generates one only when indexable. Tests require the expected sitemap and approved routes. |
| TWE-R-018 | Implemented incrementally | Strict checked-JS semantic analysis now covers configuration and permission boundary contracts in addition to existing syntax checks. |
| TWE-R-019 | Inventory complete; operational cleanup pending | Current provider name inventory, consumer proof and safe removal gate are recorded in `environment-name-inventory-2026-12-01.md`. |

### Partially remediated engineering findings

| ID | Confirmed now | Still required |
|---|---|---|
| TWE-R-012 | Operational portal modules are route-split; initial JS fell from the earlier approximately 740.54 kB/215.60 kB gzip to 387.79 kB/118.49 kB gzip. | Optimise the two legacy navigation PNGs and capture representative hosted LCP/INP/CLS and CMS interaction measurements. |
| TWE-R-013 | `TWE_TRUST_PROXY_HOPS` is bounded to 0/1/2, defaults closed at 0 and has distinct-client/spoof tests. | Verify the Cloudflare/Railway hop chain, set the exact hosted value and repeat spoof/distinct-client acceptance against staging. |
| TWE-R-004 | Separate volume instances and real scheduled backups are confirmed. | Approve RPO/RTO and complete a controlled synthetic restore drill without touching production data. |

## Remaining launch blockers and acceptance

### P0 — launch blocking

| ID | Evidence state | Remaining gate |
|---|---|---|
| TWE-R-001 | Hosted failure reported; cause still unverified | Accept authorised Superadmin/Owner/Editor login, denial, renewal, logout, revocation and temporary-authority removal using approved identities and safe reason codes. |
| TWE-R-002 | Implementation and CI confirmed; hosted acceptance pending | Trace one staging whole-site publication through database snapshot, digest, worker and exact deployment marker; then prove failed/stale recovery and rollback while preserving drafts. |
| TWE-R-003 | Critical workflow unverified | Submit one approved synthetic staging enquiry and match its reference across persistence, portal, customer acknowledgement and staff inbox; prove retry/idempotency and no PII leakage. |
| TWE-R-004 | Backups/isolation confirmed; recovery unverified | Perform the approved synthetic restore drill and record achieved RPO/RTO. |

### P1 — hosted/manual acceptance or remaining engineering

1. Run client task acceptance of the new page-first CMS flow on desktop and
   mobile, including shared ownership links, collection records, preview and
   Previous/Next autosave behaviour.
2. Verify the configured proxy hop count against the real edge chain.
3. Accept session renewal/foreground return and email sign-in on desktop and
   iOS without losing drafts.
4. Accept staff notification and customer email content in approved inboxes.
5. Run hosted desktop/mobile/keyboard/reduced-motion UAT for package,
   itinerary, theme, media retry, draft and long-editor flows.
6. Optimise the remaining legacy portal navigation images and capture hosted
   performance metrics.
7. After deployment, verify staging sitemap output and remove only the proven
   obsolete provider variable names through the documented safe gate.

## Production cutover activities — not defects

1. Record the approved SHA, content digest, deployment IDs, approvers and final
   restore point.
2. Promote only approved content/media/configuration through the replay-safe
   process.
3. Remove the holding page only after explicit launch approval.
4. Verify live HTTPS, redirects, portal protection, enquiry, notifications,
   consent, analytics, robots, canonical and sitemap behaviour.
5. Create `v1.0.0`, release notes and handover evidence after acceptance.
