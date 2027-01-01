# Travel With Ease editing guide

This describes the current workspace, not features still under construction.

For section photographs, responsive crops, shared footer/CTA imagery, ordered
galleries, Workspace Activity and navigation, see the
[CMS extension guide](./cms-access-imagery-activity-2026-11-04.md).
Superadmin changes Owner/Editor roles with an approval reference; Owners manage
Editors. At least one active Owner must remain. No portal control assigns
Superadmin.

## Menu and dashboard

The menu has three groups. **Travel Management**: Overview, Enquiries (with
enquiry forms and the detailed questionnaire) and Travel Plans (proposals and
travel packs). **Website Management**: Pages, Brand & Assets, Media library and
Email templates. **Administration**: Staff access, Activity and, for Superadmin
only, System. Staff see only the entries their role allows.

The Overview starts with **Needs attention**: new enquiries, proposals or updates
waiting for approval, client responses (changes requested or accepted), planning
fees still owed, and trips starting in the next 30 days. Each row opens the
record and names the next step, such as "Review and approve" or "Create the
travel pack". The proposal and travel pack lists show the same next step.

1. Open your staff portal and sign in with the Google account invited to the
   workspace. Complete Cloudflare verification/MFA and account activation.
2. Open **Pages**. On desktop, choose a website page from the Pages submenu;
   on mobile, use the **Website Content** tab and then choose the section.
3. Update text, choose approved library images and check alternative text.
4. Drafts autosave after you pause typing. Wait for Saved before leaving. Save
   Draft is also available. If saving fails, your input remains: use Save Draft
   to check/retry safely. On a conflict, copy your work before reloading; never
   overwrite another editor's changes blindly. Autosave never publishes.
5. Preview saved content builds the actual website layout privately. Choose
   desktop/tablet/mobile; on smaller screens switch Editor/Website preview.
   Previews expire after ten minutes and are read-only; enquiry submission and
   analytics do not run there. Rebuild a preview after changing a draft.
6. Owner and Superadmin can publish. Choose one record or explicitly the whole
   collection. Wait through Pending/Building/Deploying/Verifying until Live.
   Initial hosted worker/baseline acceptance is still pending; local code checks
   do not prove your website has changed. Keep a request reference on failure.

## Packages, Journal and Tips

Choose Packages to edit a package, tiers, reference month, disclaimer, itinerary
and images. Prices in the editor are GHS, per person sharing. Use Price coming
soon where pricing has not been supplied. Do not publish hotel names, star
ratings, payment numbers or invented prices.

Journal contains the story fields, category, author, series and approved images.
For the Journal listing, choose **Featured lead story** for one article in Website
Content → Journal; the site shows that article alongside three recent supporting
stories. Otherwise the latest published Trip Story is featured. The **All stories**
grid always includes every published article and uses the existing Category,
Series and Search filters. The section headings, introductory text and browse
link are editable under Journal editorial fields. The article detail page uses
the same underlying content.

Tips contain category, feature/order settings and optional related Journal links.
Use Publication scope to publish/unpublish one saved record without including
other drafts. Whole collection intentionally includes all saved records. Load
approved copy starts from the supplied company document, not invented samples;
select managed images separately. Revision restoration creates a draft, not a
publication. Actual hosted acceptance is tracked in the
[CMS runtime guide](./cms-runtime-2026-11-03.md).

## Brand, fonts and assets

The **Media** navigation item is the central asset library. Staff with media
permissions can upload JPG, PNG or WebP images (maximum 8 MiB), import supported
images from the approved Google Drive folder, preview, replace and archive them.
A replacement is a new revision; existing published content is not overwritten.
Images are held privately until a permitted editor selects them and publishes a
saved content revision.

Every image picker (trip photos, covers, section images, website images and
logos) also offers **Upload from device**. A photo uploaded there is saved to the
library and selected straight away; if a multi-photo picker is already full, the
photo is saved but not selected.

Phone photos in HEIC/HEIF are accepted from the device. On iPhone and iPad the
browser hands over a JPEG itself. On other devices the CMS converts the photo to
JPEG before upload, keeping it within 4096 px and 20 million pixels. The decoder
(`heic-to`, LGPL-3.0) loads only when such a file is chosen (about 790 KB
gzipped, with its own build budget). It decodes in a blob worker, so the CMS
policy adds `worker-src 'self' blob:`; scripts still never use `eval`. Google
Drive JPG, PNG and WebP images are decoded on the server. Drive HEIC/HEIF photos
preview with Drive's own thumbnail (the photo icon stands in if Drive has none)
and are converted the same way when imported, at a 2560 px longest edge: the CMS reads the original through a staff-only route, converts it to
JPEG in the browser, and the API checks the copy against the Drive original
(same revision and checksum, same shape) before saving it with the Drive source.
Automatic Drive sync leaves HEIC photos for staff to import.

Open the standalone **Brand & Assets** workspace from Website Management
or the mobile Content tabs. Select from the curated heading and body fonts or
assign uploaded images to the header wordmark, scrolled logo, footer logo,
favicon and default social preview. Logo and brand-image pickers require an
explicit selection confirmation before the draft changes. The approved defaults
remain Poiret One for headings, Quicksand for body, and the existing TWE logos.
Footer logo placement remains in the Footer content section; other page and
article images remain editable in their respective Content sections.

Only licensed, preapproved font families are selectable; uploading arbitrary
font, SVG, executable or document files is intentionally not supported by the
image-only asset pipeline. Brand edits are drafts until previewed and published,
like other content. Changing a logo or font does not bypass the verified
Cloudflare deployment process.

### Colours, buttons and fonts

**Brand & Assets** also sets the website's **Primary**, **Accent**,
**Background** and **Text** colours (picker or six-digit HEX) and the **Button
shape** (Rounded, Pill or Square). A sample shows the result, and four contrast
checks show whether text, white button text, the primary colour and the accent
stay readable. A draft can't be saved while a check fails; the save error
names the failing pair. **Use default**
resets one colour; **Restore original brand** resets colours and buttons, but
not logos or fonts. Only a Superadmin can set an exact button corner radius
(and logo sizes); the API enforces this too.

Unset values keep the approved TWE identity: navy `#010c33`, gold `#d8b56a`,
cream `#f4ede3` and text `#091331`. The website's stylesheets read these
through the `--brand-*` variables, so a published change applies across the
public site. The CMS keeps its own Faako styling. By owner decision, proposals,
travel packs and emails keep the fixed TWE styling and do not follow these
settings, so documents already sent never change appearance.

All website fonts are self-hosted from `/fonts` (SIL Open Font License); the
site no longer loads Google Fonts, and the security policy allows fonts from
this site only.

## About: accreditations

Pages, About, **Accreditations** lists the bodies Travel With Ease is accredited
by or a member of. Each needs a **Name** and a **Logo** chosen from the brand
asset library (import it from Google Drive first). **Link (optional)** must
start with `https://`; on the website the logo then opens that page in a new
tab. Use Move up and Move down to set the order, up to 24. The heading reads
"Accreditations" unless you change it. The section appears after Our story and
stays hidden until at least one accreditation is published. A logo can't be
archived while the About page uses it.

## Travel footprint

Countries explored uses the supplied countries and visit wording. Keep About,
Exact and + counts accurate; leave unknown counts blank. Source is retained for
internal accuracy, not displayed as a combined-business/founder heading. Verified
agency trip totals remain separate data; do not add personal visits into them.

## Enquiries and access

Authorised staff can open enquiries, update their status, correct contact,
summary and answer details with a recorded reason, and inspect the retained
correction history. Edit enquiry shows the questions the traveller answered, as
they saw them; the service type stays as submitted. Corrections from staff
without approval permission wait for review, where the approver sees each
changed answer before and after. Archive removes an enquiry from the active inbox without deleting it or
changing its status; use the Archive filter to review or restore it. Website
enquiry confirmation is not a booking confirmation. Do not copy personal details
into public articles or analytics. Inbox lists show only the traveller name and
an operational summary; email, phone and questionnaire details load only after
an authorised staff member opens the individual enquiry.

### Sending the questionnaire

An enquiry's **Questionnaire** panel shows whether the traveller has completed
it, and every time it was sent: by whom, when, until when the link works, and
the email's delivery status. **Send questionnaire** emails the traveller a
private link that works for 14 days. **Resend questionnaire** sends a new link
for another 14 days, and earlier links stop working. Enquiries recorded from
WhatsApp, phone or a walk-in can be sent one too if they have an email address.

You can send it once every 10 minutes, 3 times a day for one enquiry, and 30
times a day in total. When sending isn't possible the panel says why. Once the
questionnaire is completed there is nothing more to send. Change the wording
under Emails, Questionnaires, **Questionnaire invitation**. On staging every
email goes to the test mailbox.

### Detailed questionnaire

Choose a **Service** at the top to see the steps that service's clients are
asked: Travel Readiness Session, Full Trip Planning, Premium Concierge, Group
Trip Planning, Package enquiries, or Help me choose (clients who haven't picked
a service yet). Preview opens on the same service.

- A step marked **shared** is also asked for the services it names. Changes to
  its title, questions or order apply to all of them.
- **Edit for this service only** gives the chosen service its own copy of the
  step in the same place. Its questions stay shared, so wording edits still
  apply everywhere, but adding, removing or reordering questions in the copy
  affects only this service.
- **Remove step** takes the step away from this service only. A step no other
  service uses is deleted.
- **Add a step from another service** reuses an existing step.
- **Show this question** can depend on an earlier answer in the same service.

Contact, routing and group follow-up questions are fixed. Forms saved before
Premium Concierge had its own steps keep asking it the Full Trip Planning
questions until they're changed. Activation creates a new version; enquiries
already submitted keep the questions they were asked.

Use Account to manage available personal preferences and Tutorial Mode. Ask your
Owner about staff access; application roles do not grant Cloudflare, Railway,
database credentials or access to another Faako client.

If a save or publication fails, keep your text and the displayed request reference
and contact support. Never share passwords, session cookies, tokens or database URLs.

## Proposal terms

The terms a client agrees to on a proposal are your **Terms page as it is
published on the website**. When you send a proposal, the current published
Terms are copied onto it, and the client reads and accepts that copy under
"Read proposal terms". Editing the Terms page changes proposals you send after
you publish it; proposals already sent keep the wording they were sent with. A
small update that carries the client's acceptance forward keeps the terms they
accepted. If the Terms page has never been published, sending a proposal says
"Publish the Terms page before sending proposals."

## Closing out a trip

A trip is confirmed once its travel pack is approved or sent, or its group
proposal is accepted without a travel pack. **Travel Plans › Trips** lists every
confirmed trip. Choose a filter to see Upcoming, Travelling, Awaiting closeout,
Closeout overdue, Completed or Cancelled. The dashboard shows how many trips are
awaiting closeout, with overdue ones in red, and lists them under Needs
attention.

A trip is **awaiting closeout** from the day after it ends. Open it to see the
**Trip closeout** panel: a checklist of what still needs doing, each item marked
done, blocking or worth checking.

- **Blocking** items stop the trip from completing: credit owed to the client,
  an unfinished travel plan update, an open group proposal update, and travel
  pack emails still sending. Resolve them first. If one really doesn't apply,
  an Owner or Superadmin can override it with a reason.
- **Check before completing** items never stop it: an unpaid planning fee,
  unanswered feedback, reviews waiting for approval, feedback follow-ups and
  enquiry corrections.

Only an Owner or Superadmin can complete, reopen, cancel or restore a trip.
Other staff see the checklist read-only.

- **Complete trip** takes an optional closeout note. A trip that hasn't ended
  yet needs a reason to complete early; one that hasn't started can't be
  completed, so cancel it instead. A completed trip is read-only: payments,
  refunds, notes, feedback and pack links still work, but changing the plan
  means reopening it.
- **Reopen trip** needs a reason. The trip won't complete automatically for the
  next 30 days.
- **Cancel trip** needs a reason and stops any pending feedback requests.
  Credit owed or pack emails still sending must be resolved or overridden
  first. Reopen a completed trip before cancelling it.
- **Restore trip** needs a reason and makes a cancelled trip confirmed again.

Each action is listed under **Closeout history** with who did it, when and why.

### Automatic completion

Trips with nothing blocking them can complete on their own a set number of days
after they end. Owners and Superadmins set the days (14 unless changed) under
**Trips › Closeout settings**, which also says whether automatic completion is
switched on for this site. When it is, Owners get a daily email listing the
trips completed and those still blocked. Trips completed this way show
"Completed automatically" in their history.
