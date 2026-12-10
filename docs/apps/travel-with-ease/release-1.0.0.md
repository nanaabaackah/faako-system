# TWE 1.0.0 — repository release record

Prepared 6 December 2026. Repository release registered 9 December 2026.

`main` merged `develop` through PR #313 at
`7e1a1a8b63af0df521be7bfe26813d71ad9b88c9`, and the immutable repository tag
`twe-v1.0.0` points to that commit. The tagged tree is identical to
`develop` at `520c763952b4699a033316387564b5a8b45f745b`.

This records repository history only. The repository does not contain complete
independent proof for every hosted authentication, publication/rollback,
inbox-delivery or restore-drill gate listed below. Do not infer those provider
outcomes from the merge or tag.

## Accepted staging baseline

- develop: f31175e1166b8f61fa0a25d9e63f0725fbd1e331, software version 1.0.0-rc.1.
- PRs #287 (candidate), #288 (UI consistency), #291 (mobile navigation).
- User reported the final mobile corrections work and confirmed "Everything is verified" for staging UI/UX and functional acceptance. This is user-reported acceptance, not independently collected evidence for every technical test or proof of a separate client identity.
- Post-merge Faako CI, TWE foundation, TTNGH and Notebook workflows passed. TWE foundation includes isolated PostgreSQL and browser acceptance: https://github.com/nanaabaackah/faako-system/actions/runs/47679710474.
- Trello UAT and release readiness cards have an evidence comment; keep controlled engineering and production checks open until evidenced.

## Registered release changes

The API, portal and public web manifests were synchronized to 1.0.0. The scoped
authentication additions were one-time initial Superadmin activation and
selective account promotion for the approved staff accounts. Live role,
migration and provider acceptance remain evidence-specific. See
[account promotion](production-account-promotion.md).

## Scope

Public website, package/journal/tips presentation, responsive navigation and search; staff CMS with page-first editing, preview and publication; enquiries, contextual email, configurable forms, media and Drive/R2; existing brand and shared Faako controls. No new functionality beyond accepted candidate. Expanded image codecs and advanced background cleaning remain post-launch scope per candidate plan; manual release evidence is mandatory, and any release-automation deferral requires explicit approval.

## Branch review

As of baseline, develop is 33 commits ahead and one behind main; comparison shows TWE source/docs, shared UI/theme changes, lockfile, and one DEV ERP test-fixture change. Open DEV ERP PRs #289 and #92 are not included. Recheck exact main/develop diff and shared dependency compatibility before proposing the production PR; do not indiscriminately promote subsequent changes.

## Gates retained for hosted acceptance and future promotion

- Confirm exact final candidate CI and staging deployment identity; record approved content digest.
- Confirm production Access and role/migration/worker isolation, recovery and backup/restore evidence.
- Validate approved staging content/media/config export offline and production target conflict/dry-run; exclude operational/test data and credentials.
- Resolve or explicitly document supported deferrals and outstanding technical checklist evidence. No fabricated audit score or blanket pass.
- Obtain explicit cutover/import approval. Keep the holding page until separately approved; verify production health, real-role authentication, email and publication markers before release acceptance.
- The immutable `twe-v1.0.0` tag is registered. Retain rollback references and
  record actual deployment IDs; never use the tag itself as deployment proof.

See [candidate plan](release-candidate-1.0.0-rc.1.md), [version contract](software-versioning.md), [release checklist](audits/2026-11-29-production-readiness/release-checklist.md), [UAT](https://trello.com/c/uMtsq7vq) and [readiness](https://trello.com/c/Hri5RyJ4).
