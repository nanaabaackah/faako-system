# TWE 1.1.2 release plan

Date: 31 December 2026. Status: **released**. #446 merged to main on
31 December 2026 as `fc9910915`, tagged `twe-v1.1.2`; the API, which also
serves the CMS, runs 1.1.2 and started cleanly. Before this, production ran
TWE 1.1.1 (tag `twe-v1.1.1`, `ceba8775a`) on migration 052, which is unchanged.

## What 1.1.2 contains

**Google Drive HEIC photos** (#442, #444, #445). The owner chose on
30 December 2026 to convert Drive HEIC photos in the CMS (option 2), and
accepted it on staging on 31 December 2026.

- The Drive picker lists HEIC/HEIF photos (up to 8 MiB) as importable instead
  of "This image format is not supported".
- Their preview is Drive's own thumbnail, fetched by the server from Google
  thumbnail hosts only; the HEIC itself is not downloaded for a preview.
- On import the CMS reads the original
  (`GET /api/agent/media/drive/:id/source`), converts it to JPEG in the
  browser at a 2560 px longest edge, and sends it to
  `POST /api/agent/media/drive/:id/import-converted?version=N`. The API reads
  the Drive original again with the usual folder, revision and checksum
  checks, confirms the shape matches, and stores the copy with the original's
  Drive revision and checksum.
- Both routes need `media.write`; the import also needs CSRF. Both are on the
  portal proxy allowlist.
- Automatic Drive sync never imports HEIC photos; it counts them as needing
  review.

No migrations, permissions, settings or dependencies change. Production
already has the Drive and private storage settings.

## Before merging

1. #442, #444 and #445 are on staging (develop), and the owner imported HEIC
   photos from a phone there (done, 31 December 2026).
2. All required checks pass on this pull request's exact head.
3. The owner approves the merge.

## After merging

- The TWE API deploys on the merge commit (it also serves the CMS);
  `/readyz` is healthy and the logs show no errors.
- In the production CMS, Media → Refresh Drive folder shows HEIC photos with
  previews, and one HEIC import completes.
- The public website changes only when an Owner publishes content that uses
  the new images.
- Tag `twe-v1.1.2` on the merge commit.

## Rollback

Revert the merge on main. Images already imported stay in the library and keep
working; HEIC photos go back to "not supported" in the picker.
