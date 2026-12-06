# Pre-promotion UI/UX sweep — 6 December 2026

Baseline: c7a7b098f5a8a3a40bf011ef61d42c1714eeb604 (1.0.0-rc.1). Source review, not a new hosted visual certification.

## First findings and fixes

- Logo thumbnails in Brand & Appearance and its existing asset picker inherited photo cropping (`object-fit: cover`), which can hide wide or tall brand marks. Use contain with modest padding only in logo selection/comparison; preserve the normal photo crop and image bytes.
- Media keyboard focus used a fixed navy outline that could disappear on dark surfaces. Use the existing shared semantic information/focus token, including Drive and asset action controls. Exercise visible focus in the existing browser regression.

## Second source-review increment

- Workspace search refinement previously rendered selected and unselected filters as indistinguishable full-width result rows. Reuse Faako Button variants with the existing pressed state; compact wrapping controls preserve existing search behavior.
- Add visible search input focus, a minimum touch target for clearing recent searches, wrapping for long recent terms, and an existing spinner beside the asynchronous status. Extend the existing isolated browser test with a multi-group fixture and selected-filter assertions. No new search endpoint, rules or data access.
- Staff email HTML is persisted and exact-matched on retry in the notification sender. Do not casually rewrite this template during the visual sweep: any presentation change requires review of pending-job compatibility and real inbox evidence. No changes to notification delivery are made here.

## Remaining sweep

Review all public pages, actual email rendering, and portal modules/roles with light/dark, responsive, keyboard and reduced-motion states as specified in the release candidate plan. Existing browser tests and earlier visual QA are baseline evidence, not a substitute for new screenshots or real hosted acceptance. Confirm new CI before merge; record actual hosted results separately. Preserve approved visual direction, components, data and business rules. No public dark mode, codec upgrades, feature expansion or production changes.
