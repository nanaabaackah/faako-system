# ADR: Portfolio content is edited in Dev ERP and published as snapshots

- **Status:** Accepted
- **Decision date:** 2026-12-31
- **Apps affected:** byNana Portfolio (`apps/bynana-portfolio`), Dev ERP (`apps/dev-erp`), `@faako/validation`

## Context

Every portfolio edit needed a developer. Dev ERP 1.1 adds an editor for the site's
profile, experience, skills, projects, case studies, articles and page SEO. The site
is a static Astro build on Cloudflare Pages and must stay up whatever happens to
Dev ERP. The repository is public, so unpublished drafts must never be committed.

## Decision

- **One format.** All editable content is one plain-data document defined by
  `@faako/validation/portfolio-content` (version 1). Both apps check against it.
- **Dev ERP is the editor.** Dev ERP stores the draft (`PortfolioContent`) and its
  saved versions (`PortfolioRevision`), scoped to the admin's organisation and the
  `portfolio` permission. A save must pass the format and name the revision it
  started from, so an older tab never overwrites newer work. Autosaves by one person
  within ten minutes update that session's version; imports and restores always add
  one.
- **First import.** The site publishes its current content at
  `/portfolio-content.json` during each build; the build fails if the content is
  invalid. Dev ERP reads it from `PORTFOLIO_SITE_URL`, a server setting, never a
  request value. An import only creates the first draft; it never overwrites a draft
  that differs from the site.
- **Publishing.** Publish checks the draft, saves an unchangeable snapshot
  (`PortfolioPublication`, with the résumé PDF) and triggers a Cloudflare Pages deploy
  hook for the portfolio only (a second hook builds the `portfolio-preview` branch).
  Only the portfolio's organisation can publish. The build downloads that snapshot with a build-only
  secret, checks it and builds static pages as today. A failed download or check
  fails the build, so the live site stays as it was. Rollback publishes an earlier
  snapshot. `apps/bynana-portfolio/src/content/site-content.json` in the repository stays
  the fallback: it is built when publishing is not set up, before the first publish,
  and for branches other than `main` and the preview branch.
- **Images (added 2027-01-01).** Image fields choose a site image from the repository or
  an image uploaded in Dev ERP. Uploads are stored in Dev ERP's database
  (`PortfolioImage`), re-saved as WebP at most 2400 px with every photo detail (such as
  location and camera) removed, and never changed afterwards: each address includes
  part of the image's checksum. A publication records the uploaded images it uses; the
  build downloads exactly those into `public/imgs/uploads/` (never committed) and checks
  each against its checksum. An image the draft or any publication uses cannot be
  deleted, so a rollback always has its images. Uploads are capped at 15 MB each and
  200 MB in total.

## Alternatives considered

- **Dev ERP commits content to GitHub.** It would need write access to the whole
  monorepo, and drafts could be exposed in a public repository.
- **The site reads content from Dev ERP at runtime.** Dev ERP downtime would break
  the public site.
- **A hosted CMS.** It adds a paid service and a second admin surface; Dev ERP is
  already the admin centre.
- **Uploaded images in Cloudflare R2.** Cheaper for a large library, but it adds a
  service and credentials to Dev ERP. The owner chose database storage for now; the
  200 MB cap keeps it small, and moving to R2 later only changes where the build
  downloads from.

## Consequences

- The portfolio build gains a build-time dependency on Dev ERP once publishing is
  switched on; visitors never contact Dev ERP.
- Content changes deploy through the deploy hook, not commits, so they do not run
  the monorepo CI pipeline. The format and its checks are what guard them.
- Raising the format version needs a site build that can read it, released first.

## Security and data impact

- Only fields typed into the public record are published. Internal project notes,
  client names, prices and repository links are never copied automatically. Before
  every publish, a privacy check blocks anything that looks like a secret and lists new
  email addresses, repository links, internal addresses and prices for confirmation.
- `/portfolio-content.json` contains only content already public on the site. It is
  served with `X-Robots-Tag: noindex` and left out of the sitemap.
- Drafts and revisions stay in Dev ERP's database; the deploy-hook URLs and the build
  secret are server or build settings, never in a browser bundle.
- Uploaded images are checked by their bytes (JPEG, PNG or WebP only; no SVG) and
  re-encoded, so no photo details, scripts or extra data survive. Dev ERP serves them
  only to signed-in Admins of the same organisation, and to the build only when the
  latest snapshot for that target lists them.
