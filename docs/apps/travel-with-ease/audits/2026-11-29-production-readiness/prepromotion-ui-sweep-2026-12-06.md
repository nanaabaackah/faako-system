# Pre-promotion UI/UX sweep — 6 December 2026

Baseline: c7a7b098f5a8a3a40bf011ef61d42c1714eeb604 (1.0.0-rc.1). Source review, not a new hosted visual certification.

## First findings and fixes

- Logo thumbnails in Brand & Appearance and its existing asset picker inherited photo cropping (`object-fit: cover`), which can hide wide or tall brand marks. Use contain with modest padding only in logo selection/comparison; preserve the normal photo crop and image bytes.
- Media keyboard focus used a fixed navy outline that could disappear on dark surfaces. Use the existing shared semantic information/focus token, including Drive and asset action controls. Exercise visible focus in the existing browser regression.

## Remaining sweep

Review all public pages, actual email rendering, and portal modules/roles with light/dark, responsive, keyboard and reduced-motion states as specified in the release candidate plan. Existing browser tests and earlier visual QA are baseline evidence, not a substitute for new screenshots or real hosted acceptance. Confirm new CI before merge; record actual hosted results separately. Preserve approved visual direction, components, data and business rules. No public dark mode, codec upgrades, feature expansion or production changes.
