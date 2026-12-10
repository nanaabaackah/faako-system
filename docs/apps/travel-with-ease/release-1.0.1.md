# TWE 1.0.1 patch candidate

Date: 10 December 2026. Status: implementation candidate on PR #314; not yet
accepted for production promotion.

## Intended patch scope

- Require explicit confirmation when choosing CMS media and preserve the
  invoking control's focus when the picker closes.
- Restore a safe in-dialog focus target when archiving removes the control that
  opened the archive view.
- Keep Brand & Assets standalone while exposing the approved desktop Content
  submenu and mobile Content tabs.
- Preserve autosave, dirty-navigation guards, publication scope, permissions,
  loading/progress states and the shared Sileo feedback contract.
- Consolidate approved-copy sanitisation in `@faako/validation` instead of
  maintaining API and portal copies.
- Restore effective Activity and Invitations lazy boundaries and remove the
  remaining portal lint warnings.

The API, portal and public web manifests move together from 1.0.0 to 1.0.1.
This is a compatible bug-fix and stabilization release; it introduces no schema,
authentication-provider, permission, payment or infrastructure change.

The public Google tag remains on the approved stream `G-GVJ2HGT6YN` and uses
Google's basic consent-mode pattern: the first-visit consent dialog appears, no
Google tag is loaded before a visitor allows analytics, and the tag initializes
after consent. Tag Assistant can therefore report the tag as absent until
**Allow analytics** is selected. This privacy boundary is intentional; do not
switch to advanced consent mode merely to make an unauthenticated detector pass.

## Verified local evidence

- Portal lint and typecheck.
- Portal unit tests, shared validation tests and focused API
  publication/promotion tests.
- Production portal build and performance budget.
- Isolated browser coverage for Content, CMS management and mobile navigation
  across the established responsive/role/dark-mode matrix.
- Media archive focus recovery through the real Brand & Assets modal workflow.

Record exact commands and final results in the PR before merge. Local fixtures
and browser runs do not prove hosted providers.

## Promotion gates

1. Merge only after affected GitHub checks pass on the exact candidate source.
2. Confirm the staging deployment source/version and repeat authorised hosted
   authentication, publication/rollback and critical enquiry/email acceptance.
3. Obtain acceptance before a production PR or deployment.
4. Verify production component identities, public markers, health and rollback
   references before registering `twe-v1.0.1`.

Google OAuth and scheduled Drive-to-R2 synchronization remain gated on Google
approval. Do not enable, simulate or mark them complete before that approval and
hosted acceptance exist.
