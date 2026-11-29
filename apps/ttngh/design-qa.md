# TTNGH redesign QA

Date: 2026-11-28

## Reference fidelity

- Homepage keeps the approved full-height photographic hero with a dark left-to-right fade.
- The pre-redesign `Peace / Over Everything.` display treatment is restored.
- Programme content uses image-led overlay cards with persistent mobile labels and keyboard focus.
- Inner-page immersive heroes reuse the same photographic language without replacing the existing navbar, footer, or ScrollExpand treatment.
- About follows the approved history, mission/vision, founder, values, people, and future-direction sequence.
- Events uses the approved three-part featured-event composition: copy and CTA, image, then a responsive facts panel.
- News promotes the first published story and lays later stories out as an image-led editorial grid.
- Resources uses compact cards that retain author, reviewer, review date, and source context; the unpublished state remains explicit.
- Contact keeps the existing form logic while making enquiry routes and the form easier to scan on narrow screens.
- Buttons use one pill surface; buttons and fully clickable cards do not underline on hover.
- The duplicate impact placeholder and the lower homepage donation banner are absent.

## Responsive and interaction coverage

The browser acceptance suite checked every public route at 320, 375, 390, 430, 768, 1024, and 1440 pixels with standard and reduced motion.

- 224 route, viewport, and motion checks passed.
- The final inner-page fixture pass covered 18 routes at six widths and passed sticky navigation, in-page links, mobile navigation, CMS noindex, and form success/expiry/outage checks.
- No horizontal overflow was detected.
- Hero headings remained visible with and without JavaScript.
- Keyboard focus was visible on programme cards and controls.
- Hover checks confirmed no text underline on buttons, programme cards, pathway cards, or the homepage events panel.
- ScrollExpand expanded, reversed, and respected reduced motion.
- Contact validation, mocked submission states, and automatic Turnstile loading passed.
- No-JavaScript content checks passed.

## Build and content checks

- TTNGH application tests: 62 passed.
- Sanity schema and publication-boundary tests: 11 passed.
- Deterministic CMS fixture build: passed, 26 routes generated.
- Expanded editorial fixtures were also used to stress long titles, missing optional imagery, and three-item collection layouts.
- CMS hero images require approved Sanity assets, descriptive alt text, dimensions, and the Sanity CDN.

## Screenshot evidence

- Homepage: `/private/tmp/ttngh-redesign-restored-hero/`
- Inner pages: `/private/tmp/ttngh-inner-pages-final/`
- Final editorial inner pages: `/private/tmp/ttngh-redesign-editorial/`

final result: passed
