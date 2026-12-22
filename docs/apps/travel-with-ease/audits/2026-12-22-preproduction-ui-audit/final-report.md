# TWE v1.1 pre-production UI/UX audit — final report (22 Dec 2026)

This follows [findings.md](findings.md). It records what was fixed, how it was
checked, what remains, and what still has to happen before production.

**Production status:** not approved. Promotion waits for this report, green CI on
the audit PR, and staging acceptance by the owner.

## Resolved findings

All 16 findings are fixed. There were no P0 findings.

| ID | Sev | Fix | Where |
|---|---|---|---|
| F1 | P1 | Sidebar group headings keep their text height; the nav scrolls instead of squeezing rows. | `packages/theme/src/erp-shell.css` |
| F2 | P1 | `ActionButton` chooses icon and placement from the label: actions lead, forward and disclosure trail, back leads, no icon when no verb matches. All `iconPosition` props are gone. | `src/lib/actionIcon.js`, `src/components/ActionButton.jsx` |
| F3 | P1 | One icon map: each sidebar destination and website page has its own icon; send, edit, add, filter, archive, copy, hide and others were added to the shared Iconsax registry. Unknown names render nothing. | `src/lib/navigationIcons.js`, `packages/ui/src/components/IconsaxIcon.tsx` |
| F4 | P1 | `AnimatedLoadingState` takes a `layout` (list, cards, form, document, detail) and stays hidden for 160 ms, so fast loads never flash. Every CMS loading state uses the layout that matches its screen. | `packages/ui/src/components/Feedback.tsx`, `ui.css` |
| F5 | P1 | Enquiry rows use one compact layout at every width: name and summary on one line each with an ellipsis. | CMS `global.css` |
| F6 | P2 | Enquiry detail shows readable labels ("Travel dates"), staff dates ("12 Feb 2027 – 19 Feb 2027") and capitalised values. | `src/lib/enquiryView.js` |
| F7 | P2 | Motion tokens (`--sys-motion-fast/base/slow`, `--sys-ease-*`, `--sys-hover-lift`) replace 47 hard-coded transitions. Cards lift on hover, rows change background only, and reduced motion turns both off. | `packages/theme/src/system.css`, CMS styles |
| F8 | P2 | Status colours are theme tokens with dark values; chips and notices follow the theme. | `src/lib/admin-theme.js`, `travel-plans.css` |
| F9 | P2 | Sidebar role text uses the sidebar muted token at full opacity (contrast above 4.5:1). | `navigation.css` |
| F10 | P2 | The avatar exposes its name as `role="img"`. | `ProfileAvatar.jsx` |
| F11 | P2 | Builder actions stack full width on phones instead of wrapping labels. | `travel-plans.css` |
| F12 | P2 | Buttons in modals and drawers use the same radius and 44 px height as page buttons. | CMS `global.css` |
| F13 | P3 | Removed repeated copy: "On this page", "Core question", the separate enquiry kicker; hidden sections show a "Hidden" pill. | `Enquiries.jsx`, `IntakeFormEditor.jsx`, `TravelPlanBuilder.jsx` |
| F14 | P3 | Staff emails no longer have a gold top border. | `enquiry-template.js` |
| F15 | P3 | 44 px hit areas for the notice "Clear" button, "Powered by Faako" and standalone website text links, without moving the layout. | `packages/ui/src/ui.css`, website `editorial.css` |
| F16 | P3 | Manual save confirms in the inline save status only; the duplicate "Draft saved" toast is gone. | `TravelPlanBuilder.jsx`, `WebsiteContent.jsx` |

The standards these fixes follow are now written down in
[shared UI standards](../../../../design/shared-ui-standards.md) (icons, button
shape, loading, toasts, touch targets, theme tokens, motion) and the CMS section
of the [TWE design and engineering standard](../../design-engineering-standard.md).

## Verification

Run locally against the CMS demo (`pnpm run dev:twe:workspace`) with Chrome.

- **CMS crawl after the fixes:** 14 modules × 7 widths (320, 360, 375, 390, 768,
  1024, 1440) × light and dark = 196 states.
  - No horizontal overflow, no clipped text, no axe violations.
  - Dark mode: the only light surfaces flagged are the invisible native `select`
    fallback and the website brand sample on Brand & Assets, which shows the
    website's colours on purpose.
  - Small targets: only the notice "Clear" chip's visible box (55 × 29 px); its
    touch area is now 63 × 45 px.
- **Workflow crawl:** 9 workflows (proposal and pack builders, preview, create
  proposal, enquiry detail, template, page and form editors, staff invite) at
  320, 375, 768 and 1440 px in light and dark = 72 states.
  - No overflow, clipped text, unnamed controls, console errors or axe
    violations.
  - The only flags are the invisible native `select`/`date` fallbacks, the cream
    sidebar brand tile (kept for logo legibility) and the "Clear" chip's visible
    box.
- **Website crawl:** 30 pages at 320 and 1440 px. No overflow, axe violations or
  console errors. "Powered by Faako" and the standalone text links now measure
  44 px, and every page keeps exactly the height it had before the fix.
- **Spot checks:** pack builder at 320 px (actions stacked full width), create
  proposal modal at 1440 px (rectangular buttons with leading icons), sidebar
  headings, enquiry detail, list and card skeletons at 390 px in dark mode.
- **Automated checks:**
  - CMS: 131 tests, lint and build pass.
  - API: 422 tests pass.
  - Website: 136 tests, `astro check` and build pass.
  - `@faako/ui`: 36 tests and typecheck pass. `@faako/theme`: 3 tests pass.
  - New guard tests in `apps/travel-with-ease-portal/test/ui-audit-standards.test.js`
    cover the theme tokens, icon convention, skeletons, button shape, hit areas,
    toast rule and email header.

### Crawler results that are not defects

- **Home navigation timeout:** the crawler can't click "Home" by name because
  Overview is the landing page. Home renders and is covered by the workflow crawl.
- **Unnamed buttons:** buttons inside closed `<details>` (tutorial cards) are
  measured before they are shown; they have names when open.
- **Account 404s:** the local demo doesn't stub
  `/api/auth/account-promotion/status` or `/api/agent/administration/handover`.
  The real API serves account promotion, and the baseline crawl had the same
  404s. Check both on staging.

## Outstanding

These are not release blockers.

- **CMS hard-coded colours:** about 200 remain, each with a dark override. A full
  token migration is a separate refactor.
- **Website chips:** journal category and destination chips are 30–36 px tall.
  They meet WCAG 2.2 AA target size (24 px) but not the 44 px house rule.
- **Inline links in sentences** (for example "Privacy notice" in the enquiry
  form) stay text height; WCAG exempts inline links.

## Before production

1. **CI:** the audit PR passes every check on `develop`.
2. **Staging acceptance (owner):** sign in as Editor, Owner and Superadmin and
   open a client link, in light and dark, on a phone and a desktop. Check:
   - sidebar, icons and button placement;
   - loading (no flashing skeletons, the right shape for each screen);
   - proposal and pack builders, preview and send;
   - enquiry list and detail;
   - the account page, including the two endpoints above.
3. **Owner content step:** update the phone number (0208387020) in Contact
   details and the Privacy policy in the CMS, then publish.
4. Promote to production only after all three are approved.
