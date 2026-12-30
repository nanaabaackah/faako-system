# TWE v1.1 pre-production UI/UX audit — findings (22 Dec 2026)

Scope: the CMS (all modules, builders, modals), public website, client proposal and
travel pack documents, PDFs and transactional emails, on `develop` at `84874378e`.
Production promotion stays blocked until this audit, CI and staging acceptance are
approved. Fixes and verification: [final report](final-report.md).

## Method

- **Static sweep** of CMS, website, `@faako/ui` and `@faako/theme`. It covered button and icon composition, icon mappings, hard-coded colours, one-sided borders, emojis, motion values, native controls, loading states and toast usage.
- **CMS crawl:** 14 modules at 320, 360, 375, 390, 768, 1024 and 1440 px in light and dark (196 page states).
  - Checks: horizontal overflow, light surfaces in dark mode, touch targets, unnamed controls and clipped text.
  - axe (WCAG 2.1 AA) ran at 375 and 1440.
- **Workflow crawl:** at 320, 375, 768 and 1440 in both themes.
  - Screens: proposal and pack builders, preview modal, create modal, enquiry detail, template editor, page editor, form editor and staff access.
  - Checks: the same, plus dialog bounds and scroll locking.
- **Website crawl:** 30 public pages at all seven widths, with axe at 375 and 1440.
- **Documents:** the phase 7 browser matrix (proposal and pack, three themes, 320–1440) and generated PDFs in every theme.

Overall: no page or workflow scrolls sideways at any tested width, and no modal escapes
the viewport. The website and client documents have no axe violations. The main gaps
are systemic CMS conventions (icons, button composition, loading states, motion) and a
few dark-mode and content-display defects.

## Findings

Severity: **P0** blocks release, **P1** must fix before production, **P2** should fix
in this audit, **P3** polish.

There are no P0 findings.

| ID | Sev | Area | Finding | Fix |
|---|---|---|---|---|
| F1 | P1 | CMS navigation | Sidebar group headings ("Travel Management", "Website Management", "Administration") collapse to a 5–21 px sliver and read as a row of dots. `overflow:hidden` lets the grid row shrink below its text. | Shared `erp-shell.css`: headings keep their content height. |
| F2 | P1 | CMS buttons | 96 of 247 CMS buttons get a trailing arrow by default whatever their action (Cancel, Revoke invitation, Hide code). Action icons sit after the label (Create, Save, Preview, Remove, Send). Back/Previous put their arrow on the right. Tabs (Templates, Email history) use forward arrows. | `ActionButton` decides placement centrally: action icons lead, forward navigation and disclosure trail, back leads. No icon unless the action has a mapped one. |
| F3 | P1 | CMS icons | One icon serves unrelated destinations. `DocumentText` covers Proposals, Travel Packs, Pages, Forms, Questionnaire and Activity. `Sms` covers Enquiries and Email templates. `Gallery` covers Brand & Assets and Media. `People` covers Settings and Staff. Unknown names fall back to an arrow. `send`, `edit`, `add` and `filter` are missing, so "Send Travel Pack" shows no icon and "Record enquiry", "Edit…" and "Apply filters" show an arrow. "Edit enquiry" uses Save, "Archive" uses ✕, "Hide" uses an eye and "Duplicate" uses a plus. | One Iconsax mapping per destination and action, with the missing icons added. Unknown names render nothing. |
| F4 | P1 | Loading | Every loading state draws the same generic skeleton (metric tiles plus table rows) whatever is loading: the media grid, document preview, plan list, delivery panel, and "Signing you in" under Staff sign-in. Each adds the generic "Pulling the latest information." line, and a skeleton flashes on every quick refresh. | Shared skeleton layouts (list, cards, form, document, detail) matched per screen, shown only after a short delay so fast or cached loads don't flash. |
| F5 | P1 | Enquiries | In the split list, long client names and package names break mid-word into 8–10 line rows ("Alexandra-Montgomer / y-"). | Rows clamp with an ellipsis; the full value stays in the detail view. |
| F6 | P2 | Enquiries | Detail shows raw values: a "TravelTimeframe" label, ISO dates ("2027-02-12 to 2027-02-19") and a lower-case raw category ("general"). | Readable labels, staff date range, title-cased category. |
| F7 | P2 | Motion | There are no shared duration or easing tokens. Transitions use 120 ms, 160 ms, 0.18 s and others with plain `ease`. | `--sys-motion-*` tokens in `@faako/theme`, zeroed under reduced motion; TWE CMS and shared controls adopt them. Clickable cards and rows get subtle, consistent hover and press feedback. |
| F8 | P2 | Dark mode | Status pills keep light pastel backgrounds in the CMS dark theme ("Draft", "Changes Requested", "Approved"). The inline warning icon uses a cream tile. The dark token map lacks the status tokens. | Status tokens added to the CMS dark theme. |
| F9 | P2 | Accessibility | The sidebar identity role line ("Superadmin") fails contrast at 3.3:1. | Use the muted token that passes 4.5:1. |
| F10 | P2 | Accessibility | Profile avatars put `aria-label` on a `span` with no role (axe `aria-prohibited-attr`). | `role="img"`. |
| F11 | P2 | Responsive | At 320–390 px the builder action bar wraps "Update Travel Pack" onto three lines and "Update proposal" onto two, beside half-width buttons. | Action bars stack full width below 480 px. |
| F12 | P2 | Buttons | Modal footer buttons are pills, while page buttons are rounded rectangles. Heights differ (44 px vs 40 px). | One button radius and height in the CMS. |
| F13 | P3 | Copy | Redundant helper text and kickers: "On this page" on all three enquiry counters, "Core question" on every enquiry form row, a "Personalised Enquiry" kicker over the client name, and a bare "Visible" label beside each section title. | Removed, or shown once as a status. |
| F14 | P3 | Email | Staff notification emails use a 4 px gold top border, a one-sided coloured border against the UI rules. | Removed. |
| F15 | P3 | Touch targets | Website footer links (TikTok, Terms, Privacy notice) and the "Powered by Faako" link are 18–32 px tall on phones. The CMS notice "Clear" button is 29 px. | Minimum 44 px hit area through padding. |
| F16 | P3 | Feedback | Manual "Save draft" shows a "Draft saved" toast while the inline save status already says "Draft saved". | Only the inline status confirms a manual save; failures still raise an error toast. |

Checked and kept:

- **Toasts:** shared Sileo-style toasts sit bottom-right and lift above the mobile dock.
- **Modals:** stay inside the viewport at 320 px, lock background scroll and scroll internally.
- **Dropdown caret:** the rounded Faako triangle is the established Faako glyph.
- **Sidebar brand tile:** stays cream in dark mode so the logo remains legible.
- **Neutral one-sided dividers:** row and section rules are allowed under the UI rules.
- **Native `select` and `date` inputs:** they are invisible (`opacity: .001`) fallbacks behind the Faako triggers.

## Out of scope / follow-ups

- **CMS hard-coded colours:** the CMS has about 200 hard-coded colours with dark overrides. This audit converts the ones behind defects, and fixes the shared tokens so new work uses them. A full token migration is a separate refactor.
- **Staging acceptance:** run it as Editor, Owner, Superadmin and a client before production. That needs the staging deployment and is the owner's step.
