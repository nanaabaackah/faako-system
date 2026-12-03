# TTNGH comprehensive website, CMS and production-readiness audit — 30 November 2026

## Executive assessment

**Overall production readiness: 65/100. Sanity CMS maturity: 31/100. Recommendation: NO-GO for the claimed end-to-end CMS-managed production system.**

The public visitor experience is operational and the current redesign should be preserved. Production and staging APIs are healthy, the public calendar is returning current data, recent website/API CI is green, the production site is on Astro 7.4.13, and the deployed Content Security Policy uses generated hashes rather than `unsafe-inline`. These are material strengths.

The content-management workflow is not production-ready. The live Cloudflare build is not configured to consume Sanity, the public production dataset contains zero documents, and the public pages consequently render static fallback content. Several redesigned sections have no corresponding schema. Two homepage fields exist but are disconnected from the rendered heading and buttons. Editors have no authenticated draft preview, click-to-edit flow, deployment-status feedback, integrated approved-media picker, or verified edit-to-live path. Sanity's native publication state is also duplicated by a custom `publishState`, creating contradictory editor states.

This audit did not mutate production data, submit the contact form, apply a database migration, run a media import, change provider configuration, publish a Sanity document, trigger a deployment, or redesign the frontend.

### Decision by system boundary

| Boundary | Current assessment |
| --- | --- |
| Public visitor site | Operational; retain the approved redesign. |
| Railway API | Healthy in staging and production; webhook completion monitoring remains incomplete. |
| Google Calendar | Operational in the inspected range; three events returned in both environments. |
| Sanity Studio | Hosted URL is reachable and redirects to authenticated Sanity access; deployed schema, roles and editor workflows are unverified. |
| Sanity production dataset | Publicly queryable and empty: `count(*) == 0`. No approved content is currently stored there. |
| Website-to-Sanity integration | Disabled in the live public build; fallback content is rendered. |
| Draft preview | Absent; the proposed preview hostname does not resolve. |
| Drive/R2 media workflow | Implementation exists, but migration, sync, approval and Sanity export are not activated. |
| CI/CD | Recent scoped workflows pass, but `main` and `develop` have no GitHub branch protection. |

### Evidence limits

- Provider dashboards requiring authenticated owner access were not available, so Sanity roles/MFA, webhook filters, Cloudflare rollback controls, R2 privacy, Drive service-account scope and Resend retention are **unverified**, not assumed broken.
- The hosted Studio's authenticated editor UI and current deployed schema were not opened.
- Fresh browser screenshots and physical-device/assistive-technology checks are pending explicit approval to use the repository's browser tooling. Code, built artefacts, runtime responses and existing current CI artefacts support the nonvisual findings below; visual and accessibility scores remain conservative.
- The mobile performance evidence is a deterministic 390 × 844 laboratory run, not field Core Web Vitals.

## Readiness scores

### A. Overall TTNGH production readiness

| Category | Weight | Score | Basis |
| --- | ---: | ---: | --- |
| UI/UX and content quality | 15 | 12 | Approved redesign is live and coherent; current content relies on fallbacks and fresh visual capture is pending. |
| Accessibility and responsive design | 10 | 7 | Existing automated viewport/keyboard coverage is useful; no current screen-reader, Safari or physical-device proof. |
| CMS editing and visual preview | 15 | 3 | Some record schemas and projections exist; live CMS is disabled and preview is absent. |
| Events and calendar integrations | 10 | 8 | Calendar endpoint is healthy with current events; editorial Sanity event lifecycle is not active or end-to-end verified. |
| Media management | 10 | 4 | Strong gated implementation, but migration/import/approval/export and editor use are inactive. |
| Backend reliability | 10 | 9 | Both Railway environments healthy; one-replica webhook design and no deploy completion tracking reduce credit. |
| Security and privacy | 15 | 13 | Signed webhook, strong API headers, hashed CSP and contact controls; several provider controls remain unverified. |
| SEO and performance | 5 | 4 | Sitemap/metadata/static delivery and strong lab metrics; CMS detail URLs absent and no field CWV. |
| CI/CD and publishing | 5 | 2 | CI/deployments pass; branches are unprotected and edit-to-live is not proven. |
| Code quality and cleanup | 5 | 3 | Clear boundaries and tests; stale browser checks and about 93.4 MB of tracked QA artefacts remain. |
| **Total** | **100** | **65** | **NO-GO for complete CMS-managed scope.** |

### B. Sanity CMS maturity

| Category | Weight | Score | Basis |
| --- | ---: | ---: | --- |
| Redesign content coverage | 25 | 10 | Records cover programmes, events, news, resources, team, impact and partners; most page presentation remains static. |
| Editor usability | 15 | 7 | Groups, defaults and some help exist; governance terms and numerous manual requirements remain. |
| Draft and publishing workflow | 15 | 4 | Signed rebuild trigger exists; duplicate publication state and no live-status feedback. |
| Visual preview | 15 | 0 | No Presentation tool, preview application, hostname, draft session or click-to-edit. |
| Media management | 10 | 3 | Image fields and operator pipeline exist; no activated pipeline or integrated approved-media browser. |
| Flexible sections and rich text | 10 | 0 | No controlled sections and article/resource bodies are plain text. |
| Permissions and security | 5 | 4 | Public queries are restricted to published records in code; actual Studio roles/MFA/CORS are unverified. |
| Testing and operational visibility | 5 | 3 | Schema/fixture build tests exist; no real lifecycle or deployment-status evidence. |
| **Total** | **100** | **31** | **Below the historical provisional 45/100 because inactive capabilities receive no full credit.** |

## Current architecture

1. `apps/ttngh` is a static Astro site deployed through Cloudflare. At build time, `cms-source.js` and `event-source.js` can query published Sanity records. With no CMS build configuration, the site deliberately uses local content fallbacks.
2. `apps/ttngh/studio` is a separate Sanity Studio with nine document types and the Structure tool. The hosted URL is external to the public site; `/cms/` is a noindex gateway.
3. `services/ttngh-api` runs on Railway in isolated staging and production environments with PostgreSQL. It owns enquiry handling, Turnstile/Resend secrets, calendar retrieval, the signed Sanity webhook, and the gated media workflow.
4. Google Calendar is retrieved live by the API. Sanity event records supply editorial descriptions/images and may link to occurrences by UID.
5. Google Drive media may be discovered recursively and copied to environment-scoped private R2 objects, approved by an operator, converted to WebP derivatives, and exported to Sanity. None of the mutation gates are active in the inspected Railway variable set.
6. A Sanity webhook can ask Railway to invoke a Cloudflare build hook. The API reports only `queued`, which is honest, but it neither records nor observes the resulting Cloudflare deployment.

The principal duplication is not infrastructure; it is content state. Local fallback content and Sanity records are both treated as durable sources, while native Sanity publication and `publishState` duplicate lifecycle state. The former is acceptable only as an explicit emergency/empty-state strategy. The latter should be removed from the editor-facing publication model.

## Page-by-page CMS editability matrix

Legend: **Full** = schema and frontend connection exist; **Partial** = only some elements are connected; **Static** = hardcoded intentionally; **Gap** = hardcoded but should be editable; **Disconnected** = schema exists but rendered output ignores it; **Broken** = expected editing/publishing path cannot work in production. All CMS-backed rows currently remain **Broken in production** until the Cloudflare build is configured and content exists.

| Page/section | Source component | Current source | Sanity mapping | Status | Preview | Editor control and remediation |
| --- | --- | --- | --- | --- | --- | --- |
| Home hero heading | `pages/index.astro` | Hardcoded “Peace Over Everything.” | `homePage.heroTitle` exists | **Disconnected** | None | Ordinary editor should edit text within length limits; consume field while preserving typography and fallback. |
| Home hero subtitle | `pages/index.astro` | CMS or local fallback | `homePage.heroSubtitle` | Partial | None | Keep editable; production activation and lifecycle test required. |
| Home hero image | `pages/index.astro` | CMS image or local fallback | `homePage.heroImage` | Partial | None | Keep editable with crop/hotspot, alt, consent and responsive-image validation. |
| Home hero CTAs | `pages/index.astro` | Fixed Donate/Programmes links | `homePage.actions` exists | **Disconnected** | None | Use constrained CTA references/labels; lock destination classes so donation priority cannot be reversed accidentally. |
| Visitor pathways | `HomePathways.astro` | Component constants | None | **Gap** | None | Add singleton fields for label, summary and approved destination; icon chosen from an enum, not arbitrary styling. |
| Mission/introduction | `pages/index.astro` | CMS or fallback | `homePage.introduction` | Partial | None | Activate CMS and retain a safe fallback. Section heading/link may be controlled fields or intentionally locked. |
| Home programmes | `HomeProgrammes.astro` | Programme records or local fallbacks | `homePage.featuredProgrammes`, `programme.*` | Partial | None | Records/images/slugs work in fixtures. Preserve reference order explicitly; add/consume ordering and section copy. Test 0–4 records and withdrawal. |
| Home impact | `pages/index.astro`, `ImpactFigures.astro` | CMS stats when configured; otherwise local figures/milestones | `homePage.impact`, `impactStat` | Partial | None | Verification controls are appropriate. Define selected order and honest zero-state; do not reintroduce unverified placeholder copy. |
| Home event/calendar | `pages/index.astro`, `LiveUpcomingEvents.astro` | Sanity event records plus live Calendar; static previous-event fallback | `homePage.featuredEvent`, `event` | Partial | None | Activate records and verify UID linkage, feature selection, unpublish and current/past behaviour. |
| Home news/resources | `pages/index.astro` | CMS when present; local press/empty fallback | `homePage.featuredUpdates`, `newsArticle`, `resource` | Partial | None | Split selection/order by content kind, add rich text to detail records, and test withdrawal. |
| Home donation/ScrollExpand | `ScrollExpandSection.astro` | Component/page props | None | **Gap** | None | Add constrained copy/image/CTA fields; animation and layout settings remain code-owned. |
| Home partners | `HomePartnerBand.astro` | CMS or local partner fallback | `homePage.partners`, `partner` | Partial | None | Activate; preserve reference/order, validate logo alt and approved links. |
| About hero/story/founder | `pages/about.astro`, `AboutStory.astro` | Local component/content | None | **Gap** | None | Add an `aboutPage` singleton. Use verified historical fields; founder should reference a canonical team record. |
| About mission/vision/values | About page/components | Local content | None | **Gap** | None | Approved structured fields or controlled sections; no arbitrary layout controls. |
| About milestones/roadmap/CTA | About page/content | Local arrays/props | None | **Gap** | None | Add ordered records/objects and constrained ScrollExpand fields; retain evidence dates/sources. |
| Programmes hero/section copy | `pages/programmes.astro` | Hardcoded | None | **Gap** | None | Add `programmesPage` singleton. |
| Programme cards/details | `HomeProgrammes.astro`, `[section]/[slug].astro` | Sanity records or fallback | `programme` | Partial | None | Record fields render in fixture builds. Make image/summary/link/order behaviour explicit; simplify required metadata where safe. |
| Programme initiatives/FAQ/CTA | Programmes page | Hardcoded | None | **Gap** | None | Controlled page fields/sections; animation remains code-owned. |
| Events hero/recurring/FAQ/gallery/CTA | `pages/events.astro` | Hardcoded/local | None | **Gap** | None | Add `eventsPage`; do not move calendar endpoint or technical behaviour into content. |
| Featured/upcoming events | Event components | Calendar + Sanity event records | `homePage.featuredEvent`, `event` | Partial | None | Add page-level feature selection if required and verify UID/recurrence/date handling. |
| Event detail | Event story/detail routes | Sanity/local depending route | `event` | Partial | None | Test actual published record generation, metadata, registration transitions and withdrawal. |
| News hero/section copy | `pages/news.astro` | Hardcoded | None | **Gap** | None | Add a page singleton or shared collection-page fields. |
| News records | `CmsCards.astro`, `[section]/[slug].astro` | Sanity, currently empty | `newsArticle` | Full in code, **Broken live** | None | Activate build integration; replace plain text with constrained Portable Text and test metadata/images/categories. |
| Resources hero/section copy | `pages/resources.astro` | Hardcoded | None | **Gap** | None | Add page singleton/shared collection-page fields. |
| Resource records | Cards/detail route | Sanity, currently empty | `resource` | Full in code, **Broken live** | None | Retain reviewer/source/safety controls, simplify routine authoring, add Portable Text and lifecycle tests. |
| Team founder | About/team local content | Separate static object | None | **Gap/duplicate** | None | Make a canonical `teamMember` with founder/featured role or reference it from `aboutPage`. |
| Team members | `TeamGrid.astro`, `content/team.js` | Sanity if configured; eight local fallbacks live | `teamMember` | Partial, **Broken live** | None | Activate CMS; test order, consent withdrawal, portrait, biography and public links. |
| Get Involved | `pages/get-involved.astro` | Hardcoded | None | **Gap** | None | Add page singleton/controlled sections for pathways, copy, images and CTAs. |
| Support/Donate | `pages/support-us.astro` | Hardcoded | None | **Gap** | None | Add fundraising presentation fields; keep verified bank/payment infrastructure and technical endpoints locked in code/config. |
| Contact hero/copy/categories | `pages/contact.astro`, `ContactForm.astro` | Hardcoded plus local organisation fallback | `siteSettings` covers contact details only | Partial/Gap | None | Add presentation fields and optionally approved category labels; validation, topic values, API, Turnstile and routing remain code-owned. |
| Contact details/socials | Shared content/footer | CMS if configured, local fallback live | `siteSettings` | Partial, **Broken live** | None | Activate CMS and test safe link/phone/email changes. |
| Gallery albums/images | `pages/gallery.astro`, local JSON inventory | Static JSON/local files | None | **Gap** | None | Add album/image documents or approved-media references with consent, alt, order and preserved URLs. |
| Impact page | `pages/impact.astro` | Local figures, highlights and roadmap | `impactStat` only indirectly | Partial/Gap | None | Connect verified figures and model milestone/roadmap copy with evidence fields. |
| Shared navigation/logo | Layout/header | Code-owned | None | **Static intentionally** | N/A | Keep structural navigation, logo and critical CTA hierarchy controlled by code; optional labels may be constrained later. |
| Footer/contact/socials | `SiteFooter.astro` | Structure fixed; organisation data from fallback/CMS | `siteSettings` | Partial | None | Keep layout/nav technical; activate editable contact/social/registration content. |
| SEO | `BaseLayout`, record schemas | Page props plus record SEO | `siteSettings.seo`, record `seo` | Partial | None | Page singletons need SEO fields; retain canonical/schema validation and noindex on `/cms`. |

### Sensible fallback policy

Fallbacks prevent an empty public site, but silently substituting a complete second editorial source masks CMS failure. Production should fail closed for required CMS configuration and required singleton content, while collection empty states remain honest. A documented emergency fallback may be retained for rollback, but CI and health reporting must reveal when it is active.

## Findings register

### P0 — critical

No confirmed P0 exposure, draft leak, destructive migration or availability failure was found. This does not convert unverified provider settings into proof of safety.

### P1 — high

#### CMS-ACT-001 — Live website is not connected to Sanity

- **Type:** confirmed configuration/integration defect
- **Affected:** `apps/ttngh/src/lib/cms-source.js`, `event-source.js`, Cloudflare build environment, Sanity dataset
- **Current:** public team/programme pages render local fallback records; news/resources contain no CMS publications. The live Sanity production dataset reports zero documents. `cmsConfigured` is false in the deployed build.
- **Expected:** approved published Sanity records are used by production, and missing required CMS configuration fails visibly before deployment.
- **Risk:** editors cannot update the production website; fallback content can be mistaken for CMS-managed truth.
- **Fix:** configure exact Sanity project/dataset values in an isolated preview/staging build, populate reviewed singleton/record content through an approved migration, enable `TTNGH_CMS_REQUIRED=true`, validate, then promote. Do not seed production blindly.
- **Acceptance:** change a staging record, publish it, complete a deployment, observe the exact change, withdraw it, and observe its removal; production build must fail when required CMS configuration is absent.

#### CMS-COV-001 — Homepage title and actions are disconnected

- **Type:** confirmed defect
- **Affected:** `pages/index.astro:34`, `studio/schema/index.js:29`
- **Current:** `heroTitle` and `actions` exist in Studio but the page hardcodes the heading and two buttons.
- **Expected:** fields change the corresponding content without allowing editors to break the approved typography or donation hierarchy.
- **Risk:** misleading editor UI and failed stakeholder updates.
- **Fix:** render a validated title structure and constrained action objects; retain code-owned button variants/destinations or allow only approved routes.
- **Acceptance:** fixture and preview tests prove title/labels update, primary donation styling remains, invalid/external action data is rejected, and fallback remains safe.

#### CMS-COV-002 — Major redesigned pages and sections have no content model

- **Type:** implementation gap
- **Affected:** About, Get Involved, Support, Contact presentation, Gallery, page heroes, pathway cards, ScrollExpand content and page-specific SEO
- **Current:** content is maintained in Astro/components/JavaScript/JSON.
- **Expected:** ordinary editorial content is editable; technical behaviour and visual tokens stay code-owned.
- **Risk:** routine changes require engineering releases and duplicate sources persist.
- **Fix:** introduce focused singleton page schemas and a small approved section set, in PR-sized groups, beginning with content duplicated across pages.
- **Acceptance:** the UAT scenarios below can be completed without source changes and without exposing arbitrary HTML, CSS, endpoints or payment settings.

#### CMS-PUB-001 — Native publication and `publishState` contradict one another

- **Type:** confirmed workflow defect
- **Affected:** `studio/schema/index.js:45-46`, `cms-source.js`, `event-source.js`, validation
- **Current:** an editor can use Sanity Publish while the custom field remains `draft`; the public query then excludes a natively published document.
- **Expected:** one editor-facing publication state, with governance prerequisites blocking the native Publish action.
- **Risk:** editors believe content is published when it is invisible; unpublishing semantics and webhook filters become ambiguous.
- **Fix:** remove `publishState` from ordinary authoring and query native published documents. Express readiness as validation/status fields and a custom Publish action that explains unmet safeguards. Migrate values safely before query changes.
- **Acceptance:** draft, publish, republish, unpublish, delete and restore each have one clear status and correct webhook/build behaviour.

#### PREVIEW-001 — Secure draft preview and click-to-edit are absent

- **Type:** implementation gap
- **Affected:** Studio config, Astro deployment architecture, proposed `preview.thethrivingnetworkgh.org`
- **Current:** only `structureTool` is configured; no Presentation tool, preview session, server draft query, hostname or click-to-edit.
- **Expected:** authorised editors can preview accurate draft pages at desktop/mobile widths without drafts entering public builds.
- **Risk:** errors are first discovered after publication; visual authoring acceptance cannot be completed.
- **Fix:** implement the proposal below after the existing ADR is approved.
- **Acceptance:** unauthenticated requests fail closed; authorised editors preview unpublished/updated records, click a field, switch viewports, expire/logout, and produce no indexable or cached draft response.

#### PUB-OPS-001 — Publishing stops at “build queued”

- **Type:** implementation/operational gap
- **Affected:** `services/ttngh-api/src/app.js`, Cloudflare integration, Studio UI
- **Current:** signed events are validated and a build hook is invoked, but no deployment ID, completion state or failure state is persisted or shown.
- **Expected:** editor sees Draft, Ready, Deployment in progress, Live or Failed based on the actual deployment.
- **Risk:** accepted hooks are mistaken for live content; failures require engineering investigation.
- **Fix:** create a small deployment-status record keyed by content revision/build request, reconcile through a supported Cloudflare API/webhook, and expose read-only status to Studio. Do not label a `queued` response “live”.
- **Acceptance:** success, build failure, timeout, duplicate delivery and retry produce accurate status and an operator recovery path.

#### STUDIO-OPS-001 — Hosted Studio/editor controls are unverified

- **Type:** unverified operational risk
- **Affected:** hosted Studio, Sanity project roles/MFA/CORS/schema deployment
- **Current:** the URL reaches Sanity authentication, but the authenticated application was not inspected; its last-modified response does not prove current schema deployment.
- **Expected:** current schema deployed, least-privilege editor roles, MFA/SSO policy where available, correct origins and revision recovery tested.
- **Fix:** owner-led configuration review and recorded editor acceptance session.
- **Acceptance:** schema version/commit, role matrix, MFA policy, CORS origins and restore exercise are documented without exposing secrets.

#### MEDIA-OPS-001 — Media workflow is implemented but inactive

- **Type:** confirmed configuration/operational gap
- **Affected:** `services/ttngh-api/src/media`, Railway variables, media DB migration, Studio
- **Current:** provider credential names exist, but migration approval, sync, approval and Sanity-export flags/token are absent. No import or approved Studio asset was demonstrated.
- **Expected:** isolated staging proof precedes production activation, and editors select approved assets without private R2 access.
- **Risk:** claims of integration exceed actual readiness; unsafe activation could mix environments or publish unapproved imagery.
- **Fix:** follow `drive-r2-media.md` in staging, record dry-run counts and rollback, then add an approved-assets Studio input only after provider proof.
- **Acceptance:** nested/paginated discovery, idempotent rerun, duplicate handling, approval, Sanity export, alt text, consent metadata and website use all pass in staging.

#### CI-GOV-001 — Release branches are unprotected

- **Type:** confirmed operational risk
- **Affected:** GitHub `main` and `develop`
- **Current:** branch-protection API returns 404 for both branches.
- **Expected:** required review/check rules prevent direct or failing promotions.
- **Risk:** tested release workflow can be bypassed.
- **Fix:** enable protections/rulesets with required TTNGH site, Studio and API checks and controlled administrator bypass.
- **Acceptance:** direct push is rejected and a failing required check blocks merge/promotion.

### P2 — medium

| ID | Finding and evidence | Recommended fix | Acceptance |
| --- | --- | --- | --- |
| CMS-RICH-001 | News/resource `body` is a long plain string and detail rendering splits paragraphs. | Migrate to a constrained Portable Text field supporting headings, emphasis, lists, links, quotes, citations and approved inline images; no raw HTML. | Existing text/URLs migrate losslessly; renderer is accessible, XSS-safe and visually consistent. |
| CMS-FLEX-001 | No controlled page-section array exists. | Add only approved blocks to selected singleton pages; keep required structural sections fixed. | Editors can reorder permitted sections but cannot set tokens, scripts, dimensions, form/payment endpoints or accessibility controls. |
| CMS-ORDER-001 | Homepage selected programme records are filtered from the general document list, so reference order is not guaranteed; programme has no `sortOrder`. | Resolve references in array order or project ordered references; define fallback ordering. | 0–4 card cases, reorder and withdrawal are deterministic. |
| CMS-DUP-001 | Founder biography is maintained separately from team records. | Canonical team record plus founder/featured reference. | Founder edit appears consistently on About and Team; consent withdrawal removes public presentation. |
| STUDIO-UX-001 | Many required governance/metadata fields use technical terminology and routine records repeat data. | Audit each requirement; use defaults, conditional validation, reference-derived values and plain-language help. Preserve safeguarding, consent, review, source and link controls. | Nontechnical editor creates a basic news/programme record without internal vocabulary while unsafe publication remains blocked. |
| MEDIA-FMT-001 | Import accepts JPEG/PNG/WebP only; HEIC/HEIF, AVIF, animated/Google-native/shortcut files are rejected. | Keep explicit rejection until controlled conversion/quality/security tests justify additions; preserve source files. | UI/operator report explains unsupported files without partial imports or silent conversion. |
| MEDIA-UI-001 | No Studio browser for approved Drive/R2 assets. | Add a server-mediated approved-media picker that exports/selects Sanity assets and displays rights/status; never expose R2 credentials or raw private URLs. | Search, thumbnail, metadata, approval and contextual alt-text UAT passes. |
| WEBHOOK-001 | Duplicate suppression is in-memory for ten minutes and one API replica is assumed. | Retain for current scale or move idempotency to PostgreSQL before horizontal scaling; persist deployment jobs. | Restart/duplicate/concurrent delivery tests cause at most harmless duplicate builds and no missed publication. |
| TEST-001 | Several browser/a11y scripts are manual, and `check-page-consistency.mjs` contains a stale assertion expecting every ScrollExpand primary label to be “Donate”. | Update assertions to approved page-specific labels; promote stable cross-page, axe and link checks into CI. | Current design passes; a deliberate label/overflow/accessibility regression fails the required workflow. |
| CLEAN-001 | `apps/ttngh/qa` is about 84 MB and `qa-artifacts` about 9.4 MB across 96 tracked files. | Verify references, archive durable evidence outside the deployable app, retain only small intentional references, and add artefact retention rules. | Build/tests/docs links pass; repository/deployment payload decreases; no source asset is lost. |
| PERF-001 | Current lab: LCP 128 ms, CLS 0, no long tasks, 646,601 bytes/13 requests; no field or real-device evidence. | Add Lighthouse/field monitoring thresholds and physical-device checks; optimize only measured bottlenecks. | Representative mobile LCP/CLS/INP recorded with agreed budgets. |
| STUDIO-PERF-001 | Hosted Studio navigation/reference/image performance is unmeasured. | Profile authenticated Studio after real content exists, especially reference and media lists. | Baseline and thresholds recorded; no speculative custom component added. |
| PROVIDER-001 | R2 privacy, Drive least privilege, Sanity role/CORS and retention/deletion are not dashboard-verified. | Owner-led configuration review with redacted evidence and rotation/retention runbooks. | Checklist signed off; no secret values committed or logged. |

### P3 — low

| ID | Finding | Decision |
| --- | --- | --- |
| CLEAN-002 | Dormant payment modules remain unmounted. | Keep until product/architecture owner decides; remove only with docs/tests in a separate PR. |
| ASSET-001 | Company-profile PDF is roughly 784 KB. | Optimise only from the approved source while checking readability and URL stability. |
| DOC-001 | Numerous historical TTNGH status documents can be mistaken for current truth. | Preserve dated evidence, but link this audit as the current index and mark superseded claims. |
| DEP-001 | A moderate `minimatch` advisory is transitive through Sanity CLI/oclif; the patched major is incompatible with the current tree. | Monitor supported upstream upgrades; no unsafe monorepo override. No high/critical TTNGH-scoped finding was observed. |

### Already resolved and not reopened

- Production is on Astro 7.4.13/Node 22.23.4-era build requirements.
- The public build now emits a hash-based CSP with no `unsafe-inline`; the API retains strong no-store/frame/nosniff/referrer/permissions headers.
- TTNGH site/Studio CI, deterministic fixture build validation and mobile performance/CSP checks exist and the latest main workflow passed.
- Contact production health reports enquiries ready; staging intentionally reports enquiries disabled.
- The homepage includes milestones plus dedicated news and resource areas; this audit does not propose another visual redesign.

## Publishing assessment and target workflow

### Current sequence

1. Editor edits a Studio document.
2. Sanity autosaves a draft.
3. Editor must also choose custom `publishState=published` and satisfy document validation.
4. Editor invokes native Publish.
5. A configured Sanity webhook is expected to send an event.
6. Railway validates HMAC signature, timestamp, project/dataset/type/id and rate limits/deduplicates the request.
7. Railway POSTs the Cloudflare build hook and responds `queued`.
8. Cloudflare builds static pages if its build environment is correctly configured.
9. There is no stored deployment completion/failure signal for the editor.

Steps 5–9 were not proven with a real content mutation in this audit. The current empty dataset and disabled public build prevent an end-to-end acceptance result.

### Target sequence

1. Draft autosaves normally.
2. A readiness panel explains any blocking governance requirement in plain language.
3. Authorised editor previews the draft in the secure preview application.
4. One Publish action validates prerequisites and uses Sanity's native publication state.
5. Signed, environment-specific webhook creates an idempotent deployment job.
6. Cloudflare build/deployment ID is observed and shown as **Deployment in progress**.
7. Only an active successful deployment is shown as **Live**, with URL, revision and time.
8. Failure is shown as **Publication failed** with safe retry/escalation guidance.
9. Unpublish/delete follows the same tracked rebuild lifecycle; revision restoration is previewed before republishing.

## Secure visual preview proposal

Retain the static production site. Add a small, separately deployed server-rendered Astro preview application at the proposed hostname only after DNS and the existing preview ADR are approved.

- Use Sanity Presentation in Studio with an explicit preview URL and stega/click-to-edit metadata.
- Authenticate through Sanity's supported Studio/preview flow or an approved organisation identity boundary; do not invent a second password database.
- Store the Sanity viewer token only on the preview server. Never expose it through `PUBLIC_*`, HTML, logs or public client queries.
- Resolve a signed, short-lived preview session; validate return paths against an allowlist to prevent open redirects.
- Query `drafts` perspective only on the authenticated preview server. Production continues to query `published` at build time.
- Send `Cache-Control: private, no-store`, `X-Robots-Tag: noindex, nofollow`, deny framing except the exact Studio origin required for Presentation, and prevent sitemap inclusion.
- Reuse the production components/design tokens so desktop and mobile previews faithfully render the approved redesign. Do not fork the visual system.
- Provide draft/published badges, loading/error/expired-session states, page navigation and unpublished record routes.
- Confirm Cloudflare/Railway hosting supports SSR and session controls; preview may be a separate deployment boundary rather than converting the public site.

Estimated effort is medium-to-large: architecture/security approval, preview adapter and auth, draft data layer, Presentation/stega wiring, deployment/DNS, provider configuration, and security/browser UAT. It should be its own reviewed PR series and must precede claims of editor readiness.

## Media assessment

### Verified in code

- Recursive and paginated Drive discovery, root ancestry validation and read-only provider access.
- JPEG, PNG and WebP intake with 8 MiB and 24-megapixel limits.
- Immutable duplicate/version/checksum handling.
- Environment-scoped private R2 keys and no public media endpoint.
- WebP derivatives at 640, 1280 and 1920 pixels.
- Separate migration, sync, approval and Sanity-export gates.

### Not activated or unverified

- Media registry migration applied in either Railway database.
- Actual Drive traversal with current service-account permissions.
- R2 write/privacy/lifecycle verification.
- Import, human approval, Sanity upload, Studio selection or website use.
- Consent metadata linkage and operator recovery on partial failure.

HEIC/HEIF, AVIF, Google-native files, shortcuts, animated media and arbitrary formats are not supported. That is a safe explicit limitation, not a defect to bypass automatically. If conversion is added, use isolated decoding, pixel/size/time limits, malware/content checks where appropriate, quality comparison and source preservation.

## Security and privacy assessment

### Confirmed controls

- No browser-exposed secret was identified in inspected TTNGH source/configuration names.
- Sanity public queries select published perspective, reject draft/version IDs and validate approved CDN image metadata.
- Webhook signature, five-minute freshness, environment identifiers, payload bounds, rate limiting and bounded duplicate suppression exist.
- Contact input is bounded/validated, warns against sensitive health details, uses Turnstile and has production readiness health.
- Production CSP uses hashes; framing is denied; API responses carry request IDs and defensive headers.
- Media mutation paths are off by default and use separate approval flags.

### Risks/gaps

- The Sanity dataset is publicly readable. It is empty now; before activation, approve a policy that only public website content belongs there. Never store counselling case data, private enquiries or internal consent documents in the public dataset.
- Actual Studio memberships, least privilege, MFA, CORS, token scopes and token rotation are unverified.
- Draft preview has no authentication because it does not yet exist.
- Actual R2 privacy/lifecycle, Drive service-account scope, PostgreSQL network controls and Resend retention are unverified.
- Branch protections are absent.
- Contact delivery was not tested with a real person/message to avoid an external side effect.

Mental-health claims, urgent-support notices, resource sources/review, impact verification, event accessibility, safeguarding and photographic consent remain valid publication prerequisites. They should be made understandable and conditional, not removed for convenience.

## Events and calendar assessment

- Both Railway environments returned three events for 1 November 2026–1 January 2027 with approximately five-minute freshness.
- Production and staging health were successful; no invented date was introduced by this audit.
- The public site combines live Calendar occurrences with published Sanity editorial records. Editorial UID matching supports recurring occurrences, while the calendar remains the current source for occurrence times.
- Time zone defaults to `Africa/Accra`; event schema includes start/end, format, venue/address/online URL, registration state/capacity/accessibility and optional programme link.
- No Sanity event document exists in production, so featured editorial event selection, record detail generation, UID collision, withdrawal and image paths are not live-verified.
- Required staging tests: upcoming/past boundary, time zone, recurring UID, duplicate published UID rejection, registration open/closed/not-required, missing/invalid image, empty/error calendar, unpublish/delete and build failure.

## Performance, SEO and accessibility

The latest main artefact reports, at 390 × 844: LCP 128 ms, CLS 0, zero long tasks, 646,601 transfer bytes and 13 requests with no CSP violation. These are excellent synthetic values but not field evidence. The static site uses responsive WebP assets and limited hydration; no measured reason exists to replace Astro or add a client-heavy builder.

Production exposes 20 local routes in the sitemap, disallows `/cms` in robots, and has canonical/metadata/structured-data helpers. There are no CMS detail URLs because there are no CMS records. The proposed preview/staging environments require explicit noindex at headers and page metadata; the preview hostname currently does not resolve.

Automated checks cover several viewport and keyboard/error states, but WCAG conformance is not claimed. Fresh audit capture must still check crop/contrast, heading hierarchy, focus visibility, navigation/dialog traps, reduced motion, touch targets, overflow, form errors/status, alt text and screen-reader announcements on representative Safari/iOS, Chrome/Android and desktop keyboard/screen reader combinations.

## Cleanup register

| Candidate | Evidence/references | Risk | Recommendation |
| --- | --- | --- | --- |
| Tracked QA screenshots/artefacts | `apps/ttngh/qa` ~84 MB; `qa-artifacts` ~9.4 MB; 96 tracked files | Low-to-medium: docs may link to references | Inventory links, archive dated evidence outside deployable app, retain only approved design references. |
| Stale consistency assertion | `check-page-consistency.mjs` assumes one Donate label for all ScrollExpand sections | Low; currently manual, but can create false failures | Update to component/route contract and add to CI after stabilising. |
| Founder content duplication | static founder plus CMS team model | Medium content drift | Canonical team record/reference migration. |
| Fallback/CMS dual source | local full collections plus optional CMS | Medium hidden configuration failure | Required CMS mode in production; retain explicit emergency fallback only. |
| `publishState` duplication | schema plus native Sanity state | High publishing confusion | Migrate and remove from editor workflow/query. |
| Plain-text body renderer | news/resource body splitting | Medium usability/content limits | Portable Text migration and safe renderer. |
| Dormant payment modules | API code unmounted | Medium if removed without roadmap | Retain pending owner decision; separate cleanup PR if cancelled. |
| Historical status documents | many dated TTNGH reports | Low operational confusion | Preserve history, add superseded banners/current index. |
| Large company PDF | ~784 KB | Low | Optimise from approved source only; preserve public URL. |
| Transitive minimatch advisory | Sanity CLI/oclif tree | Low-to-medium tooling exposure | Monitor supported dependency update; no incompatible override. |

No file should be deleted solely from this audit. Each cleanup PR must run reference search, static build, link/metadata validation and relevant browser tests.

## Editor UAT checklist

| # | Scenario | Current status | Evidence / corrective action |
| ---: | --- | --- | --- |
| 1 | Change homepage hero heading | **Broken** | Field exists; frontend hardcodes heading. Connect and preview-test. |
| 2 | Change hero photograph | **Partially supported** | Code supports CMS image; live CMS disabled and no preview. |
| 3 | Update primary Donate CTA label | **Broken** | `actions` ignored. Add constrained action mapping. |
| 4 | Edit visitor-pathway card | **Unsupported** | Component constants; add controlled fields. |
| 5 | Change programme summary/image | **Partially supported** | Record fields render in fixtures; activate CMS and lifecycle-test. |
| 6 | Reorder programme cards | **Broken/ambiguous** | Reference selection exists but order is lost by filtering. |
| 7 | Update About content | **Unsupported** | No About schema. |
| 8 | Edit founder/team profile | **Partially supported** | Team model exists; founder duplicate and live CMS disabled. |
| 9 | Publish formatted news article | **Unsupported** | Record supports plain text only; dataset empty/no preview. |
| 10 | Add/update reviewed resource | **Partially supported** | Strong fields/validation, but live integration and rich text absent. |
| 11 | Create event and verify calendar appearance | **Partially supported/not tested** | Calendar and editorial record are separate; no provider mutation was made. |
| 12 | Update featured event | **Partially supported** | Home reference exists; no live record/lifecycle proof. |
| 13 | Add approved gallery photograph | **Unsupported** | Gallery uses local JSON/assets. |
| 14 | Replace ScrollExpand image | **Unsupported** | Page/component prop; no schema. |
| 15 | Update donation-purpose copy | **Unsupported** | Support page hardcoded. |
| 16 | Preview before publishing | **Unsupported** | No preview application/Presentation tool. |
| 17 | Publish and confirm production | **Broken/not tested** | Public build not CMS-configured; no completion status. |
| 18 | Restore prior revision | **Not tested** | Native Sanity capability likely available; authenticated workflow unavailable. |
| 19 | Unpublish a record | **Not tested/ambiguous** | Duplicate `publishState` complicates semantics. |
| 20 | Recover from failed deployment | **Unsupported** | No editor status/retry/rollback workflow. |

## Functional and release acceptance checklist

### CMS correctness

- [ ] Production CMS configuration is required and independently verified without exposing tokens.
- [ ] Reviewed singleton/record content exists in staging; content migration has rollback/export.
- [ ] Every matrix row has an explicit editable/locked decision.
- [ ] `heroTitle` and constrained actions render correctly.
- [ ] Programme selection order and 0–4/withdrawal cases pass.
- [ ] Custom publication state is migrated to one native workflow.
- [ ] Safeguarding, consent, source/review, impact and link validation still block unsafe publication.

### Preview and publishing

- [ ] Preview ADR approved; authenticated SSR preview deployed with noindex/no-store.
- [ ] Draft/unpublished routes and click-to-edit pass desktop/mobile UAT.
- [ ] Preview token never appears in browser source, logs or public build artefacts.
- [ ] Create/update/republish/unpublish/delete/restore events are filtered and signed correctly per environment.
- [ ] Duplicate/replayed/stale/invalid webhook events are rejected or safely idempotent.
- [ ] Deployment queued/in-progress/live/failed states reflect Cloudflare, not only hook acceptance.
- [ ] Rollback and retry are demonstrated in staging.

### Media

- [ ] Separate staging migration approved/applied and rollback recorded.
- [ ] Read-only Drive and private R2 preflight pass with least privilege.
- [ ] Nested/paginated discovery and unsupported-format reporting pass.
- [ ] Import rerun is idempotent; updated revision produces a new immutable object.
- [ ] Approval/consent and Sanity export are proven with a non-sensitive test asset.
- [ ] Editor selects the approved asset, supplies contextual alt text and publishes it in preview/staging.

### Quality/security/operations

- [ ] Fresh 390/768/1440 screenshots and interaction capture reviewed against approved design.
- [ ] Keyboard, reduced-motion, axe, screen-reader and physical iOS/Android checks recorded.
- [ ] Links, redirects, headings, metadata, structured data, sitemap and robots pass for generated CMS routes.
- [ ] Field performance and agreed LCP/CLS/INP budgets recorded.
- [ ] Studio roles/MFA/CORS, dataset policy, token scopes/rotation, R2/Drive/Postgres/Resend controls reviewed.
- [ ] `main` and `develop` protection/rulesets require relevant checks.
- [ ] Staging and production health, calendar, contact safe test, deployment and rollback are independently verified.

## Remediation roadmap and PR boundaries

### Group 1 — CMS correctness (P1)

1. Add failing tests for disconnected hero/actions, reference order and publication states.
2. Connect existing fields while preserving the approved components and donation hierarchy.
3. Design/migrate away from custom `publishState`; keep governance as conditional validation/custom Publish checks.
4. Configure CMS-required staging and seed only reviewed content through an exportable migration.

Use separate PRs for frontend field connection, publication-state migration, and environment/content activation. The latter requires explicit operator approval and rollback artefacts.

### Group 2 — secure visual editing (P1)

Approve the preview ADR, build the isolated SSR preview, add Presentation/click-to-edit, then perform security and editor UAT. Do not convert the production site to SSR.

### Group 3 — complete content coverage (P1/P2)

Add page singletons in bounded slices: About/Team; Support/Get Involved; Contact presentation; Gallery/Impact; remaining homepage and collection-page presentation. Use a canonical founder record and preserve existing URLs/fallback rollback.

### Group 4 — editor experience (P2)

Introduce constrained Portable Text, plain-language validation/help, better structure/navigation and a small approved section array where ordering genuinely benefits editors. Avoid an unrestricted visual-builder framework.

### Group 5 — media and publishing operations (P1/P2)

Run the gated media proof in isolated staging before building the approved-media Studio input. Persist deployment jobs and add Cloudflare completion/failure feedback. Verify all event lifecycle variants.

### Group 6 — final readiness and cleanup (P2/P3)

Expand required browser/accessibility/link checks, collect field/mobile performance, enable branch protection, archive redundant QA artefacts, resolve stale tests/docs, and complete staged production acceptance. Each group needs a focused PR, documented rollback and no unrelated redesign.

## Final recommendation

**Continue with Sanity and introduce selected custom editor components; do not migrate CMS.**

Sanity already provides the appropriate document model, revision history, native draft/publish capability, Portable Text, Presentation and asset library. The observed failures are integration, schema coverage, workflow design and activation gaps—not evidence that Sanity cannot meet TTNGH's needs. A migration would add risk while recreating capabilities already available.

The right target is a customised but restrained Studio: page singletons, canonical records, conditional governance validation, constrained Portable Text and sections, secure Presentation preview, an approved-media selector, and real deployment feedback. Keep the public Astro site static, keep technical forms/payment/infrastructure locked in code, and preserve the approved navbar, footer, typography, photographic cards, donation hierarchy and animations.

The system can move to **GO** only after an ordinary editor demonstrates the complete staging sequence **Edit → Preview → Publish → Deployment complete → Confirm live**, plus withdrawal, restoration and failed-deployment recovery, with the security and production acceptance checklist signed off.
