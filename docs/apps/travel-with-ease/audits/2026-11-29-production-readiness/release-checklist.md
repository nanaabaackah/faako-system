# Production release, rollback and acceptance checklist

All boxes are intentionally unchecked until evidence from the release candidate exists.
These unchecked cutover actions are not application-quality defects. Mandatory
entry gates still block launch until confirmed evidence exists.

## P0 entry gates

- [ ] Exact release commit is reviewed, merged to `develop`, promoted through the approved path to `main`, and all required CI checks pass.
- [ ] Production Access hostname/audience/issuer/IdP/policies/MFA/session durations are reviewed without exposing secrets.
- [ ] Superadmin, Owner, invited Editor, unauthorised identity, disabled identity, renewal, logout and account-switching cases pass in production.
- [ ] Temporary setup authorization is absent after activation.
- [ ] Critical staging enquiry produces one DB record/reference, correct portal record, customer acknowledgement and staff notification in the approved test inbox.
- [ ] Saved-version inconsistency is resolved and the approved publication scope is unambiguous, atomic and visible.
- [ ] Failed/stale publication recovery preserves the previous verified site and all drafts.
- [ ] Production migration inventory, runtime/migration roles, TLS, organisation/environment identity and worker parity pass read-only preflight.
- [ ] Backup schedule/retention and environment isolation are confirmed; controlled synthetic restore meets approved RPO/RTO.
- [ ] Content/media/template/form promotion dry-run contains only approved active data and is replay-safe.

## P1 acceptance

- [ ] Exact Railway image actually decodes every approved image format fixture; HEVC HEIC is proven or clearly deferred/unsupported.
- [ ] Batch Drive import, progress, safe failure reasons, retry, duplicate prevention, private R2, selection and publication pass on staging.
- [ ] Hosted session suspension/resume and update refresh preserve drafts on desktop and iOS/Android.
- [ ] Package interaction, itinerary, STE, overlays, Contact, editor information architecture, media picker and drafts UI pass desktop/mobile/keyboard/reduced-motion UAT.
- [ ] Manual enquiry creation is tenant-scoped, permissioned, audited, idempotent and does not send unintended mail.
- [ ] Proxy/IP rate limiting is proven against the real hop chain and spoofed forwarding headers.
- [ ] Performance measurements meet approved thresholds with no regression to enquiry or CMS responsiveness.
- [ ] Robots, canonical metadata and sitemap contain exactly the approved public release.

## Cutover

- [ ] Record immutable release SHA, software version, content snapshot/digest, provider deployment IDs and approvers.
- [ ] Record current production database backup/restore point before migrations or promotion.
- [ ] Deploy migrations before code that requires them; stop on preflight/identity/ledger/role failure.
- [ ] Deploy API and correct worker variants; confirm readiness and queue health without forcing job states.
- [ ] Promote approved content/media/configuration and verify exact publication marker and public pages.
- [ ] Remove the holding page only with explicit launch approval.
- [ ] Verify HTTPS, redirects, Access protection, public enquiry, notifications, analytics consent, robots/sitemap and no secret/PII leakage.
- [ ] Create the approved v1.0.0 tag/release notes only after acceptance; content-only publications do not change software version.

## Rollback

- [ ] Define the last known-good application deployment and publication snapshot before cutover.
- [ ] Application rollback does not overwrite a newer verified CMS publication.
- [ ] Database changes are backward compatible or have a reviewed environment-scoped reversal/forward-fix plan.
- [ ] Failed promotion/deploy leaves the holding or previous verified site available and keeps drafts/history/media intact.
- [ ] Notification/publication jobs are reconciled by immutable IDs/digests; never manually relabel a job Live.
- [ ] After rollback, rerun health, readiness, auth denial, portal, enquiry persistence, queue and public marker checks.

## Formal decision record

- [ ] Business Owner accepts content, enquiries, staff workflow and handover.
- [ ] Engineering accepts security, recovery, observability, release identity and rollback evidence.
- [ ] All P0/P1 findings are closed with hosted evidence or an explicitly approved non-launching deferral.
- [ ] Final score is recalculated; no score is inferred from Trello completion.
- [ ] Final verdict and approvers are recorded as NOT READY, READY WITH CONDITIONS, or READY FOR PRODUCTION.
