# TTNGH audit remediation register — 3 December 2026

This register updates, but does not rewrite, the evidence in the [30 November audit](comprehensive-audit-2026-11-30.md). A repository change is marked complete only when its tests pass. A provider or production item remains gated until the named acceptance evidence exists; configuration files and implementation code are not proof of live activation.

## Implemented and verified in the repository

| Finding | Status | Evidence |
| --- | --- | --- |
| CMS-COV-001 | Complete | Homepage title, constrained actions, pathways and ordered references are consumed by the approved homepage components. Invalid or external action data fails validation. |
| CMS-COV-002 / CMS-FLEX-001 | Complete for the audited page scope | Eleven fixed page singletons control heroes, page SEO, calls-to-action and FAQs. About values/roadmap, programme initiatives, event recurring content, Get Involved paths/partners, Support purpose, and Impact milestones/roadmap use a constrained section model. Editors cannot add HTML, scripts, design tokens, payment settings, external section actions or page-inappropriate section types. Gallery albums use consent-approved Sanity assets. |
| CMS-PUB-001 | Complete | The competing `publishState` field/query was removed. Native Sanity draft/publish state is the only publication state. |
| CMS-RICH-001 | Complete | News and resources use allowlisted Portable Text with a safe renderer and no raw HTML. |
| CMS-ORDER-001 | Complete | Homepage programme reference order is preserved; fallback collections retain explicit `sortOrder`. |
| CMS-DUP-001 | Complete | One consented `teamMember.isFounder` record supplies both About and Team. Zero or multiple founders fail a required CMS build. |
| TEST-001 | Complete in CI definition | The stale universal Donate assertion was removed, approved page-specific actions are checked, and the consistency browser suite is a TTNGH workflow step. |
| CLEAN-001 | Complete | The 96 generated QA screenshots were removed from the deployable app and `qa/` plus `qa-artifacts/` are ignored. Source and documentation references were checked first. |
| MEDIA-FMT-001 | Partially expanded by approved format | Bounded AVIF decoding is covered by a real conversion test. HEIC/HEIF, Google-native files and shortcuts remain explicitly rejected until the deployment decoder and security policy are approved. |
| WEBHOOK-001 | Safe at current scale | Configuration continues to enforce one replica while deduplication is in memory. `pageContent` and `galleryAlbum` changes now trigger builds. Horizontal scaling remains prohibited until durable jobs exist. |

Verification on this branch: 64 website unit/contract tests, 14 Studio schema/boundary tests and all 67 API tests pass. A production build run with Node 22.23.4 generated all 22 routes, and the fresh output passed the consistency browser gate at 390px and 1440px. CI remains the authoritative clean-environment gate.

## Implemented safeguards awaiting provider acceptance

| Finding | Repository state | Required external acceptance before marking complete |
| --- | --- | --- |
| CMS-ACT-001 | `TTNGH_CMS_REQUIRED=true` fails closed unless Sanity configuration, both required singletons, all eleven page documents, a programme and exactly one founder exist. | Configure isolated staging, migrate reviewed content, publish/edit/withdraw a record, observe completed Cloudflare deployments, then promote the exact configuration. Never seed production blindly. |
| STUDIO-OPS-001 | Fixed singleton navigation, plain-language field help and current schemas are in source. | An owner must deploy the Studio schema and record role matrix, MFA/SSO policy, CORS origins, schema commit and revision-restore exercise. |
| MEDIA-OPS-001 / MEDIA-UI-001 | Recursive/paginated Drive discovery, private R2 storage, review gates, Sanity export and standard Sanity asset selection are implemented. | Apply the isolated media migration in staging, run plan/sync/approval/export with a non-sensitive asset, verify rights/alt/consent, and record rollback. Provider credentials and private URLs must not enter Studio or the repository. |
| CI-GOV-001 | Required TTNGH website, Studio and API workflows exist. | A repository administrator must enable `main` and `develop` rulesets, require review and relevant green checks, constrain bypass, then prove a direct push and failing merge are rejected. |
| PROVIDER-001 | Environment names, safe defaults and runbooks are in source. | Owners must review R2 privacy, Drive scope, Sanity role/CORS, token rotation, retention/deletion and Resend/Postgres controls with redacted evidence. |
| PERF-001 / STUDIO-PERF-001 | Existing lab/browser gates remain available; generated evidence is no longer committed into the app. | Record representative physical-device field metrics and authenticated Studio measurements after staging has real content. Do not substitute desktop emulation for physical iOS/Android acceptance. |

## Architecture/approval gates — not implemented

These items must not be represented as fixed:

- **PREVIEW-001:** the proposed secure-preview ADR still needs approval of the identity group, access owner, hostname and Cloudflare Access/session model. Repository rules prohibit inventing or replacing authentication. Do not expose Sanity drafts from the static public build.
- **PUB-OPS-001:** the current webhook honestly reports `queued`; it does not report `live`. Durable deployment jobs, Cloudflare completion/failure reconciliation and a read-only Studio status surface require a focused data migration/API design and provider credentials. Approve that design before adding tables or a competing status model.

## Release gate

The implementation can be merged after CI passes, but production readiness remains **NO-GO** until the provider acceptance rows are evidenced and the two architecture gates are approved and delivered. Final acceptance is an ordinary editor completing **Edit → Preview → Publish → Deployment complete → Confirm live**, followed by withdrawal, restore and failed-deployment recovery without draft leakage or misleading status.
