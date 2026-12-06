# TWE 1.0.0-rc.1 — release candidate preparation

Date: 6 December 2026. Status: proposed staging candidate; not approved for production. Freeze feature scope until launch.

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

## Deferred after launch
- Sharp version standardisation, shared media package, HEIC/HEIF/AVIF/TIFF support, advanced background cleaning and padding trimming.
- Non-critical design refinements and separately scoped features. Existing media/branding functionality remains a launch requirement.
- Automated release registration and extended System Health/release-history UX may be deferred only with recorded approval; manual version/tag/deployment evidence remains mandatory.

## Acceptance gates
- Affected CI on exact candidate, staging deployment identity and single-search responsive acceptance.
- Real-role authentication/profile persistence, enquiry persistence and actual customer/staff receipt, hosted publication and rollback, existing media/scheduled sync and client content approval.
- Production environment/role/migration/worker isolation preflight, tested recovery, approved-content export and offline validation, target conflict check and explicit import authorization.
- Final synchronized 1.0.0 release build, production smoke and publication marker, explicit holding-page removal approval, then immutable twe-v1.0.0 tag and release notes.

PR #286 passed Faako CI, TWE foundation, TTNGH and Notebook Impact before merge; this is not certification of the new candidate or hosted acceptance. No production code, database, R2 content, configuration, indexing or holding-page state is changed by preparation.

See [software versioning](./software-versioning.md), [release preparation](./release-preparation-2026-11-25.md) and [release checklist](./audits/2026-11-29-production-readiness/release-checklist.md).
