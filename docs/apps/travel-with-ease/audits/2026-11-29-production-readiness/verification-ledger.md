# Verification ledger and technical assessment

## Repository and tests

| Evidence | Result | Interpretation |
|---|---|---|
| Ref refresh | `develop` `12f88bc`; `main` `2e30ec8`, both 29 Nov | Audit is based on refreshed remote refs, not the unrelated dirty checkout branch. |
| Lint | Passed with three existing warnings | Warnings are non-blocking cleanup, not a green-quality blanket. |
| Typecheck | Passed | Portal/web semantic checks pass; API script is syntax checking only. |
| API unit tests | 252/252 passed | Strong code-level evidence, including new whole-site publication, manual-enquiry, verified-email and mixed-result Drive batch contracts. |
| Portal tests | 47/47 passed | New publication, identity, theme, enquiry, media and navigation assertions pass; not hosted UX acceptance. |
| Public web tests | 105/105 passed | Static/build contract evidence; manual UX findings still govern observed behaviour. |
| Builds | API/CMS, portal and web passed | CMS bundle warning and sitemap warning remain findings. |
| Isolated PostgreSQL | Passed in required PR #275 foundation CI | The initial local audit lacked `TWE_TEST_PG_BIN`; the merged candidate later passed the isolated integration stage. This does not prove provider backup/restore or hosted publication. |

The initial remediation's combined passing unit-test count was **404**. The
merged candidate subsequently passed the required monorepo, TWE foundation,
browser and isolated PostgreSQL checks in PR #275. The first local attempt hit
sandbox listener restrictions; rerunning with localhost permission passed.
Portal and public semantic checks also passed (Astro: 0 diagnostics), and all
three lint commands completed without errors. Three existing portal warnings
remain in untouched `EmailTemplates.jsx` and `TermsEditor.jsx`. The TTNGH Node
engine warning is unrelated to TWE and was not converted into a TWE defect.

## Hosted read-only evidence

| Area | Staging | Production | Limitation |
|---|---|---|---|
| API | `/healthz` 200; `/readyz` 200 | `/healthz` 200; `/readyz` 200 | Availability does not prove business journeys. |
| Railway services | API, DB, notification worker and publication worker each report one live replica/latest success; API sourced from `develop` | Same four roles live/latest success; API sourced from `main` | Logs, queue drain and end-to-end delivery were not mutated/tested. |
| Portal perimeter | Cloudflare Access redirect | Cloudflare Access redirect | No authorised sign-in or post-Access shell/API acceptance. |
| Public site | Full site responds | Intentional holding page responds with `noindex` | Deliberate pre-launch restriction. Track its removal and live SEO verification as cutover work; do not score it as an application defect. |
| Backups | Bucket/volume names visible | Bucket/volume names visible | Backup API unavailable; schedule, retention and restore not proven. |
| Staged provider changes | None | None | Audit made no live configuration changes. |

Railway's connector representation showed potentially shared-looking database volume identifiers between environment views. This is not sufficient to allege shared storage. It is a verification question requiring the Railway dashboard/database identity, not a conclusion.

## Security assessment

### Strong controls observed

- Express fingerprint header disabled; explicit bounded JSON body; exact origin allowlists and shared security headers.
- Access JWT: RS256, exact issuer/audience, service-token rejection and current assertion required.
- Local session: opaque `__Host-` Secure/HttpOnly/SameSite=Lax cookie, bounded by the Access expiry; CSRF and exact Origin on state changes.
- Server-side tenant and permission enforcement; UI checks are not treated as authoritative.
- Embedded portal uses exact Host allowlisting and protected route allowlisting.
- Database transactions, environment/organisation identity checks, deterministic migrations and separate runtime/migration role expectations.
- Drive is read-only, ancestry-scoped, paginated, checksum/version validated and redirect resistant.
- Media is decoded/re-encoded into private immutable assets; SVG is not accepted; failure cleanup exists.
- Structured safe reason codes and tests against secret/PII leakage.

### Open security/reliability findings

- **P0:** real production Access policy, MFA, staff binding, role and revocation acceptance is missing.
- **P1:** proxy trust/IP rate-limit configuration must be aligned to the actual Cloudflare/Railway hop chain without trusting arbitrary forwarded headers.
- **P1:** provider values and edge headers must be verified; presence of environment-variable names is not proof.
- **P1:** upload format expansion must retain real decoder validation, decompression limits, SVG rejection and metadata removal.
- **P1:** backups and restore are unproven.
- **P2:** current dependency/advisory evidence and a production security-header capture should be attached to the release candidate.

No critical injection, client-only authorization, permissive CORS, public registration, hard-coded secret or deliberate auth bypass was found in the reviewed TWE paths. This statement is scoped to inspected source and is not a penetration-test result.

## UI/UX and responsive assessment

The platform uses approved fonts, shared Faako controls, accessible dialogs, semantic public content, keyboard fallbacks and reduced-motion branches. This remediation resolves the local click-only package flip, redundant detail CTA, one-way itinerary reveal, long-scroll navigation, distant media action, flat draft list, unclear primary publication workflow and the CMS page-flow mismatch. Manual UAT remains stronger evidence for experienced quality; taxonomy/filter drift, missing STE presentation, inconsistent overlays, field grouping within individual page editors, vague placement labels and generic Contact layout remain open.

These should be corrected with existing primitives and a page-first information architecture. Do not replace the underlying content model merely to change navigation, and do not remove image fields until every public renderer/reference is traced.

## Performance and cost assessment

- Regular-worktree API/CMS build after remediation: portal JS 740.54 kB minified/215.60 kB gzip; CSS 199.41 kB/31.38 kB gzip; logo/navigation PNG assets include 266.60 kB and 1,362.83 kB files. The bundle warning remains open.
- Public site produces responsive WebP variants and statically renders 40 pages, but no current Lighthouse/Web Vitals/resource waterfall was captured.
- Media conversion is inside the API service; raising format/size/concurrency limits could contend with enquiries and portal traffic.
- Each hosted role currently reports one replica. This is cost-efficient but requires queue/availability monitoring and tested recovery; adding another service is not justified by current evidence.

Recommendations: lazy-load portal editors, split large modules, optimise brand assets, keep media concurrency bounded, capture p50/p95 request and worker timings, and alert on queue age/failures rather than scaling pre-emptively.

## SEO, analytics and privacy

- Published metadata, canonical/OG, consent-gated analytics and private questionnaire exclusions have extensive automated coverage.
- The current build warns that the sitemap has no pages and does not create `sitemap-index.xml`; fix and verify against the approved release routes.
- Production's holding page correctly remains `noindex`. This is an intentional
  pre-launch restriction, not an SEO implementation failure. Live robots,
  canonical and sitemap acceptance remains a production cutover activity.
- No enquiry/contact values should enter analytics, logs or URLs. Recheck consent rejection/revocation and production-only Search Console after launch approval.

## CI/CD and cleanup inventory

1. Make API `typecheck` semantically meaningful over time; retain syntax checks but do not label them as type proof.
2. Add/restore disposable PostgreSQL 17 CI evidence for migrations, roles, tenancy, publication and idempotency.
3. Preserve affected browser suites and add the 28 UAT regressions; do not mark them passed from source inspection.
4. Fail release evidence if expected sitemap is absent, while allowing the intentional holding build to remain distinct.
5. Split `WebsiteContent.jsx`, `MediaLibrary.jsx` and the CMS entry bundle along stable page/workflow boundaries.
6. Centralise source-image policy and remove only verified obsolete configuration names after a cross-environment consumer inventory.
7. Keep historical audits immutable as dated evidence; this folder supersedes their readiness conclusion without rewriting history.

## Trello reconciliation snapshot

At refresh, the release-readiness card had 55 items (25 complete, 30 incomplete). The detailed TWE-029 read returned 178 checklist items (155 complete, 23 incomplete); this differed from the earlier stated checkpoint, so it was not reset wholesale. Reconciliation reopened 12 completed UAT cases contradicted by the 29 November observations/current evidence and added 10 genuinely missing consolidated items to each tracker. The resulting release card is 65 items (25 complete, 40 incomplete); TWE-029 is 188 items (143 complete, 45 incomplete). Both cards received an evidence comment. TWE-025 could not be retrieved at the supplied URL; TWE-026 remains available but contains no checklist. Tracker state is not used as a readiness score.
