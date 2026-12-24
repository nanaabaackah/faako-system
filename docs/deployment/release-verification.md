# Verifying a release

Merging into `main` or `develop` starts deployments in Cloudflare Pages and Railway that GitHub CI does not wait for. A failed deployment leaves the previous version live, so a site can stay out of date without anyone noticing. TTNGH's production build failed on every `main` commit for almost three weeks in December 2026 before it was found.

## Check a commit

Both providers post their results back to the commit on GitHub: Cloudflare as `Cloudflare Pages: <project>` checks, and Railway as `<project> - <service>` statuses. `scripts/ci/deployment-report.mjs` reads those results with the GitHub CLI, so it needs no hosting credentials and changes nothing:

```sh
node scripts/ci/deployment-report.mjs <commit>
node scripts/ci/deployment-report.mjs <commit> --wait-minutes 30
```

It lists every deployment as `deployed`, `skipped` (Railway watch paths, or Cloudflare when it reports one), `pending` or `failed`. The exit code is 0 when nothing failed or is still running, 1 when any deployment failed, and 2 when one is still running after the wait. Cloudflare's build queue has taken up to about an hour, so a release can stay `pending` for a while without anything being wrong.

Run it after every merge into `main`, using the merge commit. A Pages project skipped by its watch paths may post no result at all, so a missing project is not an error. A `failed` result for an app the release changed means that app is still on its previous version: read the provider's build log, fix the cause, and redeploy only that app.

## Alerts

The report checks one commit when you run it; it does not watch for you. For alerts, turn on the providers' own failure notifications, which cost nothing:

- **Cloudflare:** Notifications → Add → Pages → *Deployment failed*, for production deployments of every Pages project.
- **Railway:** each project's notification settings, with deploy failures sent by email.

A GitHub workflow that waited for every deployment would use up to an hour of Actions time on each merge, which counts against the plan's minutes once the repository is private.

## Not covered

- TWE website releases are published by the TWE publication worker, not by Git. Check them in the portal's Publication history.
- CMS-triggered rebuilds, such as TTNGH's Sanity hook, are not tied to a commit and do not appear in the report.
