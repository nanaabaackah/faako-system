# TWE 1.0.0 — proposed production release

Date: 6 December 2026. Status: release preparation only; NOT yet authorized for production cutover or tag registration.

## Accepted staging baseline

- develop: f31175e1166b8f61fa0a25d9e63f0725fbd1e331, software version 1.0.0-rc.1.
- PRs #287 (candidate), #288 (UI consistency), #291 (mobile navigation).
- User reported the final mobile corrections work and confirmed "Everything is verified" for staging UI/UX and functional acceptance. This is user-reported acceptance, not independently collected evidence for every technical test or proof of a separate client identity.
- Post-merge Faako CI, TWE foundation, TTNGH and Notebook workflows passed. TWE foundation includes isolated PostgreSQL and browser acceptance: https://github.com/nanaabaackah/faako-system/actions/runs/47679710474.
- Trello UAT and release readiness cards have an evidence comment; keep controlled engineering and production checks open until evidenced.

## Proposed release changes

Synchronize API, portal and public web manifests to 1.0.0. The scoped release-blocking authentication additions are one-time initial Superadmin activation and selective account promotion for the two approved staff accounts. No schema or provider changes. Re-run affected CI and confirm deployed final build identity; live role and migration acceptance remain required. See [account promotion](production-account-promotion.md).

## Scope

Public website, package/journal/tips presentation, responsive navigation and search; staff CMS with page-first editing, preview and publication; enquiries, contextual email, configurable forms, media and Drive/R2; existing brand and shared Faako controls. No new functionality beyond accepted candidate. Expanded image codecs and advanced background cleaning remain post-launch scope per candidate plan; manual release evidence is mandatory, and any release-automation deferral requires explicit approval.

## Branch review

As of baseline, develop is 33 commits ahead and one behind main; comparison shows TWE source/docs, shared UI/theme changes, lockfile, and one DEV ERP test-fixture change. Open DEV ERP PRs #289 and #92 are not included. Recheck exact main/develop diff and shared dependency compatibility before proposing the production PR; do not indiscriminately promote subsequent changes.

## Mandatory gates before production

- Confirm exact final candidate CI and staging deployment identity; record approved content digest.
- Confirm production Access and role/migration/worker isolation, recovery and backup/restore evidence.
- Validate approved staging content/media/config export offline and production target conflict/dry-run; exclude operational/test data and credentials.
- Resolve or explicitly document supported deferrals and outstanding technical checklist evidence. No fabricated audit score or blanket pass.
- Obtain explicit cutover/import approval. Keep the holding page until separately approved; verify production health, real-role authentication, email and publication markers before release acceptance.
- Register immutable twe-v1.0.0 only after verified production acceptance; retain rollback references and record actual deployment IDs.

See [candidate plan](release-candidate-1.0.0-rc.1.md), [version contract](software-versioning.md), [release checklist](audits/2026-11-29-production-readiness/release-checklist.md), [UAT](https://trello.com/c/uMtsq7vq) and [readiness](https://trello.com/c/Hri5RyJ4).
