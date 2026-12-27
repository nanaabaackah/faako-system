# TTNGH content operations

Updated 18 October 2026. Studio and published-content reads are live. The production
dataset is PUBLIC; team/event publication filters returned zero records in the
[audit](production-status-2026-10-18.md). Editor access, migration completeness and
publish/withdrawal rebuilds are not yet verified.

## Who controls what

Editors control structured content. Developers control templates, navigation, styles, security and schemas. No drag-and-drop page builder, private enquiry records, donor records or generally publishable testimonials are included.

The organisation must name a CMS administrator and backup administrator, editorial approver, mental-health/safeguarding reviewer, event owner and calendar owner. Do not invent names or grant all editors administrator access.

## Collections and publication gates

| Type | Website usage | Required publication checks |
| --- | --- | --- |
| siteSettings | Organisation/contact/social details, SEO defaults, approved registration details | Organisation name, summary, tagline, contact email and safe public URLs |
| homePage | Hero text, introduction, featured programmes/event/updates, impact, CTAs and partners | Headline/subtitle/introduction, safe CTA destinations |
| programme | /programmes and /programmes/[slug] | Audience, format, availability, owner, safeguarding approval, image/alt, summary/body, slug and SEO |
| event | /events listings, homepage feature, /events/[slug], .ics | Owner, ordered dates, IANA timezone, format, public venue/joining information, registration state, accessibility, image/alt, SEO; capacity only with approval |
| newsArticle | /news and /news/[slug] | Author/date, title, summary/body, image/alt, slug and SEO |
| resource | /resources and /resources/[slug] | Author/owner/reviewer, approved review/date, linked sources, answer-first summary, urgent-support notice when relevant, slug and SEO |
| teamMember | /team | Approved biography, name/role, image/alt, publication consent; separately approved public links |
| siteSettings.founder | /about, /team | A required reference to one existing, consented team profile. That profile also needs a quote. |
| impactStat | Homepage and /impact | Verified value/label, measurement period, source and responsible owner |
| partner | Homepage partner section | Name, logo/alt, safe link; approved context only |
| pageContent | Inner-page heroes and ScrollExpand calls to action | Approved page copy, images, internal links and SEO; design and technical behaviour remain code-owned |
| galleryAlbum | /gallery | Album title/summary/order and consent-approved Sanity photographs with contextual alt text |
| eventStory | "Previous events" on /events, and /events/stories/[slug] | Title, summary, slug and SEO; cover photo/alt; plain-text story (blank line between paragraphs); optional consent-approved photos, gallery album link and related links (website paths or HTTPS) |
| mediaCoverage | "In the news" on /news (and the homepage when no news is featured), and /news/coverage/[slug] | Title, summary, slug and SEO; publisher, the publisher's date, HTTPS link to the full report, main photo/alt; own short summary credited to the publisher; optional second photo and gallery album link |

Both Studio and the build validate content. Studio errors block normal publishing; the build rejects invalid published records even if a token/API bypassed Studio. Sanity's native draft/publish state is the only publication state; draft and release namespaces are excluded from public builds. Duplicate slugs/singletons fail the build. SEO descriptions are 50–160 characters; titles max 120 and slugs max 96. Images must resolve to Sanity CDN assets with dimensions. News and resource Portable Text is rendered through an allowlisted component without raw HTML.

## Initial migration

### Gallery, event stories and media coverage — 27 December 2026

These used to be hard-coded in the website (`src/content/gallery.json`,
`event-stories.js` and `press.js`). The website now reads them only from Sanity,
with no code fallback, so a page that has no published record is simply absent.
The copy, photos and alt text moved unchanged into
`apps/ttngh/studio/migrations/move-editorial-content/content.js`.

The move script creates 2 gallery albums, 4 event stories and 2 media coverage
records as **drafts** with stable ids (`galleryAlbum.<slug>`, `eventStory.<slug>`,
`mediaCoverage.<slug>`), uploading the 14 photos from `apps/ttngh/public`. It never
changes a document that already exists, so it is safe to rerun. Dry run first:

```sh
SANITY_STUDIO_PROJECT_ID=<project-id> SANITY_STUDIO_DATASET=staging \
  pnpm --dir apps/ttngh/studio exec sanity exec migrations/move-editorial-content/run.mjs --with-user-token
```

Add `-- --apply` to the end to create the drafts. Then, in Studio, publish the
gallery albums first, then the event stories and media coverage. Do this on
staging before the change reaches the staging website, and on production before
it is released to `main`, so `/gallery`, `/events/stories/*` and `/news/coverage/*`
never go missing. The records' ids contain a dot, so builds need `SANITY_READ_TOKEN`.

Coverage dates use the publishers' report addresses (owner decision, 27 December
2026): Pulse Ghana 22 October 2026 and Yemmey 28 October 2026. Pulse Ghana's own
page metadata says 22 October 2025, which looks like an error on its site; check
before publishing.

### Team draft preparation — 19 October 2026

At the user's request, seven missing team profiles were created as Sanity drafts:
Emefa Adonu, Frances Acquaye, Basilila Nanbigne Adu-Wusu, Maame Ebe Ackah,
Marian Roberts, Ruby Adeley and Vivienne Aklasi. Dzifa Tay Ansah already had a
record and was left untouched. Names, roles and portrait mappings came from
`apps/ttngh/src/content/team.js` and the documented approved image inventory.
Portrait copies were uploaded to Sanity; originals were unchanged.

All seven records were read back with `drafts.` IDs, the legacy custom publication field and
image references. No profiles were published. The custom field has since been retired in favour of Sanity's native publication state. Approved biographies were not in
the repository source, so biography fields were deliberately left blank rather
than invented. Profile consent remains pending editorial confirmation; this does
not revoke the previously confirmed photography-library permission.

To complete them in Studio: open Team Member, verify names/roles/portraits, supply
approved biographies, confirm profile publication consent, select exactly one founder profile,
and publish only after approval. Verify the resulting rebuild and team
page on mobile/desktop. Draft preparation is not an end-to-end publishing test.

Follow-up on 19 October: the user approved concise role-based biography copy.
That copy was saved to all seven existing drafts and read back successfully.
These are role descriptions, not independently verified credentials or career
histories. Dzifa's existing record and all consent/publication states were left
unchanged. Biographies are no longer blank; profile consent confirmation and
publication review remain outstanding. Nothing was published by this update.

Populate approved content from the company profile/proposal and the consent-confirmed Drive library. Preserve source/photo context, never infer diagnoses, participation as a counselling client, names or dates. Use the [image inventory](phase-1-image-inventory.md). Optimised local photography remains available; the Drive originals are unchanged.

Create the site settings, homepage and fixed page documents. Populate and approve programme, founder/team, partner and verified impact entries before switching on required CMS mode. Required production builds fail when these records are missing rather than silently returning to local fallbacks.

## Publishing workflow

1. Create a draft and record its responsible owner and approved source.
2. Check facts, links, dates, alt text, image rights/context, accessibility and review metadata.
3. For resources, obtain the named reviewer's approval; do not fabricate an urgent-support contact.
4. Resolve all Studio validation errors and use Sanity's native Publish action. There is no second publication-state field.
5. The signed webhook requests an Astro rebuild. Check build completion and the preview output, not just webhook acceptance.
6. Review mobile/desktop and links before approving production. Keep preview noindex.
7. Preserve the slug after launch. A changed public URL needs a developer-reviewed tested redirect.
8. To withdraw public access, unpublish the record, trigger a rebuild, verify website and public API removal and handle assets/cached copies. Escalate consent/safeguarding withdrawals promptly. Never store private consent evidence, enquiries or health details in published records.

This static site does not provide draft-preview sessions or timed publication scheduling. Date fields describe the publication, not a scheduler. Use approved previews and deliberate publication.

## Events and the calendar

Sanity is the only source for events: upcoming/past listings, full event pages, schema, registration, accessibility, local calendar downloads and the month calendar on the Events page. To put an event on the calendar, publish it in Sanity; it appears after the next website build. Listings work without JavaScript; the month grid needs JavaScript. Current/past state is evaluated at build time, so retain the scheduled rebuild.

The Google Calendar connection was removed on 20 December 2026 (owner decision). Do not make a personal Google calendar public for the website. Explicit “Add to Google Calendar” links on event pages remain; they only open Google when a visitor selects them. The old Google Calendar UID field in Studio is hidden unless it already has a value. See the [retired calendar design](calendar-data-source.md).

## Editor accounts

Visit /cms or the approved Studio URL. Sign in with the same method used to accept the invitation. Account creation does not grant TTNGH access. For email/password accounts use Sanity's recovery flow; Google/GitHub accounts recover through that provider. Require MFA where available, keep a backup organisational administrator, revoke leavers and audit roles. See [Sanity account management](https://www.sanity.io/docs/platform-management/manage-your-account).

## Monthly review

Review resource dates, programme availability, event registrations, contact details, photo consent and impact sources. Check failed builds/webhooks and record approval evidence. No contact-message retention or case management belongs in the CMS.

## Choosing the founder

The founder is chosen once, in **Site settings → Founder**, by selecting an
existing team profile. Do not create a second profile for the founder, and do
not tick a founder box on team profiles: that legacy flag is hidden and only
read until Site settings names a founder.

The website build stops with a message that names the fix when:

- Site settings points to a team profile that is not published;
- no founder is chosen and the legacy flag is on zero or several profiles;
- the founder profile has no quote.

To move existing data, run the migration as a dry run first, review it, then
apply it, staging before production:

```sh
pnpm --dir apps/ttngh/studio exec sanity migration run set-founder-reference --project <project-id> --dataset staging
pnpm --dir apps/ttngh/studio exec sanity migration run set-founder-reference --project <project-id> --dataset staging --no-dry-run
```

The migration only sets the reference to the profile that already carries the
legacy flag, and refuses to guess when there is not exactly one.

