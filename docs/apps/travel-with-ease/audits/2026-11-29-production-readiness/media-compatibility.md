# Media compatibility and Drive/R2 assessment

## Current pipeline

`Google Drive → MIME/size listing filter → ancestry and metadata validation → bounded download → Sharp decode/re-encode → private immutable R2 variants → authenticated CMS selection → publication snapshot → public derivative`

The current implementation is safe but too narrow:

- `src/media/drive.js` queries and validates only JPEG, PNG and WebP, up to 8 MiB. Invalid/unsupported/inaccessible/moved files are caught and silently omitted from the returned list.
- `src/media/images.js` repeats the same MIME allowlist, caps decoded input at 24 million pixels, rejects multi-page/animated input, applies EXIF orientation, prevents enlargement, and emits metadata-free WebP variants at 640/1280/1920, quality 82.
- The scanner imports at most three candidates per tick, but service-level concurrency protection makes imports effectively serial. Its public status reports imported count, missing descriptions and a generic error only.
- The portal accepts one direct file or up to ten Drive selections and repeats the 8 MiB/JPEG/PNG/WebP policy. Selected files use a sticky bounded action bar with per-file alternative text and retry feedback.
- R2 objects are private and failed candidate objects are cleaned up; immutable source revision checks provide duplicate protection.

## Decoder evidence

Local dependency evidence: Sharp 0.34.5, libvips 8.17.3 and libheif 1.20.2 are present. A representative public HEVC-based `.heic` fixture was recognised as HEIF metadata (1280×854, two pages), but actual conversion failed with `Support for this compression format has not been built in`. The existing application rejected it earlier because `image/heic` is outside the MIME allowlist.

### JPEG remediation evidence — 2026-12-04

The staging JPEG regression was traced to the shared Sharp input policy using
`failOn: "warning"`. That setting promoted recoverable EXIF/ICC decoder warnings
from otherwise valid smartphone JPEGs to fatal failures, after which the API
replaced every decoder reason with the same “invalid, animated or too large”
message. The direct upload, Drive preview, Drive import and scheduled sync paths
all use this shared function, so the defect affected every ingestion route.

The shared policy now fails on actual decode errors, continues to enforce the
8 MiB, 24 MP, MIME/content-match and single-frame limits, applies EXIF
orientation, converts colour to sRGB and emits metadata-free WebP derivatives.
Validation failures distinguish byte/pixel limits, unsupported types,
MIME/content mismatches, animation/multiple pages and decoder failures without
returning libvips internals. A 3024×4032 EXIF-oriented JPEG regression test
passes locally and verifies output dimensions, sRGB colour and removal of EXIF
and ICC data. Exact staging acceptance with the originally failing photograph
remains required after deployment.

Therefore:

- HEIC/HEIF is **not supported** by the tested build.
- Metadata recognition is not decoder proof.
- Railway support is **unknown** until the exact production image/build decodes representative HEVC HEIC fixtures.
- No additional codec/service should be selected until licensing, native compatibility, CVE maintenance, build size, memory and CPU are measured.

## Compatibility decision matrix

| Source format | Current | Proposed v1 behaviour | Required proof |
|---|---|---|---|
| JPEG/JPG | Accepted | Accept, orient, strip metadata, WebP variants | Existing fixtures plus high-resolution limit tests. |
| PNG | Accepted | Accept; preserve alpha; WebP variants | Transparent fixture and pixel/size bounds. |
| WebP | Accepted | Accept/re-encode; reject unsafe animation policy | Static and animated fixtures. |
| HEIC/HEIF | Rejected; local HEVC decode fails | P1 target: decode and convert only if target runtime codec is proven; otherwise clearly report unsupported and keep source untouched | Real iPhone HEVC samples in exact Railway image, orientation/colour/privacy/resource measurements. |
| AVIF | Rejected by application | Accept only after actual target decode tests and bounded resource measurements | Representative 8/10-bit, alpha and corrupt fixtures. |
| TIFF | Rejected | Safe single-image support where practical; reject multipage/unsupported compression clearly | Representative compressions, page count and decompression limits. |
| BMP | Rejected | Evaluate; accept only if Sharp target decoder and resource limits are safe | Actual fixture and large-dimension abuse test. |
| GIF | Rejected | Static-first policy; reject animation until product policy exists | Static/animated fixtures and explicit user message. |
| SVG | Rejected | Continue rejecting arbitrary upload/pass-through | Security regression test; separate sanitisation decision if ever needed. |
| RAW/DNG | Rejected | Defer after v1 unless a maintained bounded decoder is approved | Cost/licensing/security study. |
| Corrupt/unsupported | Silently absent in Drive listing | Discover/report safely without disrupting scan; no publish | Per-file reason, no secret/provider-body leakage. |

## Resource policy to validate

Do not remove the 8 MiB/24 MP limits speculatively. Build a fixture matrix covering typical current phones, panoramas, portraits, transparency, corrupt headers, extreme dimensions and compression bombs. In the exact Railway container measure:

- peak resident memory and libvips concurrency;
- decode and derivative wall time;
- source byte and decoded-pixel limits;
- three derivative sizes plus 480px private preview;
- temporary disk use and request streaming;
- impact on `/readyz`, enquiry latency and portal requests with one and bounded concurrent imports.

A candidate limit may be raised only when peak memory remains comfortably below service limits under the chosen concurrency and requests abort predictably. Keep media work bounded/serial or in a small queue inside the existing API unless evidence justifies a separate architecture decision.

## Required implementation

1. Create one server-owned source-format policy used by Drive query/metadata/download, direct upload, preview, scanner and the portal's UX hints.
2. Separate discovery from acceptance so unsupported/oversize/inaccessible files produce counts and safe per-file reasons instead of disappearing.
3. Preserve strict ancestry, read-only Drive scope, checksum/version validation, immutable source provenance, private R2 and database uniqueness.
4. **Implemented locally:** batch import is bounded to ten files, reuses per-file immutable source/version idempotency, reports partial results and retains only failures for explicit retry. Hosted/DB/resource acceptance remains open.
5. Keep originals untouched in Drive. Apply orientation, consistent colour handling, metadata/GPS removal, no enlargement and deterministic WebP variants.
6. **Implemented locally:** selection/import actions use a sticky bounded bar with count, alternative text, safe-area offset and per-file failure messages. Hosted keyboard/mobile acceptance remains open.

## Acceptance

- The exact Railway build decodes each approved representative format, not merely metadata.
- All variants have expected dimensions/alpha/orientation and contain no private metadata/GPS.
- Unsupported, oversize, failed-download, failed-conversion and inaccessible files are visible with safe actionable reasons.
- A mixed batch imports valid images, preserves failures for retry, creates no duplicates and does not impair enquiry/API readiness.
- Newly imported private media can be selected, saved, previewed, published and served only through approved public derivatives.
- Unit, integration, isolated PostgreSQL, browser, resource and hosted staging tests pass before production promotion.
