# Pre-promotion UI/UX sweep — 6 December 2026

Baseline: c7a7b098f5a8a3a40bf011ef61d42c1714eeb604 (1.0.0-rc.1). Source review, not a new hosted visual certification.

## First findings and fixes

- Logo thumbnails in Brand & Appearance and its existing asset picker inherited photo cropping (`object-fit: cover`), which can hide wide or tall brand marks. Use contain with modest padding only in logo selection/comparison; preserve the normal photo crop and image bytes.
- Media keyboard focus used a fixed navy outline that could disappear on dark surfaces. Use the existing shared semantic information/focus token, including Drive and asset action controls. Exercise visible focus in the existing browser regression.

## Second source-review increment

- Workspace search refinement previously rendered selected and unselected filters as indistinguishable full-width result rows. Reuse Faako Button variants with the existing pressed state; compact wrapping controls preserve existing search behavior.
- Add visible search input focus, a minimum touch target for clearing recent searches, wrapping for long recent terms, and an existing spinner beside the asynchronous status. Extend the existing isolated browser test with a multi-group fixture and selected-filter assertions. No new search endpoint, rules or data access.
- Staff email HTML is persisted and exact-matched on retry in the notification sender. Do not casually rewrite this template during the visual sweep: any presentation change requires review of pending-job compatibility and real inbox evidence. No changes to notification delivery are made here.

## Third source-review increment

- Public search recent heading was affected by global display-heading typography; explicitly preserve compact UI body typography. Align clear action touch target, result focus contrast and long text wrapping with the existing search controls. Extend the mobile search browser test with an 80-character recent term and computed typography/touch/overflow assertions.
- Contact enquiry link now uses the existing Faako arrow icon instead of a text glyph, with the same downward direction and destination. Contact details can wrap within the existing layout. No new public routes or theme.

## Fourth source-review increment

- Draft listing now uses the existing full-row interaction pattern, with page-specific accessible names, a compact revision summary and the established arrow icon. No change to which drafts are listed or opened.
- Editor/website preview and email viewport toggles use shared selected/unselected button variants. Rich-text preview uses semantic selected-state tokens, and email template cards use the same focus token as media controls.
- Existing save status text is preserved; display the established spinner during asynchronous autosave for page and email editors. No change to autosave timing or writes. Update existing browser assertions for draft navigation and email preview selection.

## Fifth source-review increment

- Preview generation is an explicit asynchronous operation, not initial page loading. Replace its skeleton with the existing indeterminate activity indicator and live status; do not invent progress percentages. Keep action spinners visible in compact mobile command bars. Publication progress uses the semantic accent token and reduced-motion mode stops decorative spinner and disclosure rotation animations.
- Profile photograph selection exposes a focus ring on the visible label when its visually hidden file input receives focus. Add browser coverage against the real control, without selecting or uploading a file.
- While switching website sections, the command bar reports Loading rather than presenting the previous saved version as the current section. Existing save-state and publication behavior is unchanged.

## Sixth source-review increment

- Staff notification presentation aligns its header padding, logo sizing/fallback and heading with customer acknowledgement, and adds viewport metadata. Preserve the exact previous HTML as an explicitly allowed legacy version for queued jobs. Recipients, reference, link, plain text, security checks and idempotency keys are unchanged; never rewrite a pinned payload. Add a legacy retry/tamper regression test.
- Extend existing browser acceptance to render actual generated customer/staff delivery HTML at 320, 390 and 768px using an isolated browser, with external requests blocked. Check viewport, horizontal fit, logo source/alternative text and staff CTA. This does not certify actual inbox rendering or remote asset loading. The approved PNG remains unchanged.
- Compact activity pagination at narrow widths while preserving previous/next behavior.

## Remaining sweep

Review all public pages, actual email rendering, and portal modules/roles with light/dark, responsive, keyboard and reduced-motion states as specified in the release candidate plan. Existing browser tests and earlier visual QA are baseline evidence, not a substitute for new screenshots or real hosted acceptance. Confirm new CI before merge; record actual hosted results separately. Preserve approved visual direction, components, data and business rules. No public dark mode, codec upgrades, feature expansion or production changes.
