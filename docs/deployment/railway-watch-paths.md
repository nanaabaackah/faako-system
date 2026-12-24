# Railway dependency-aware watch paths

Generate recommendations from the existing workspace graph:

```sh
node scripts/ci/railway-watch-paths.mjs
node scripts/ci/railway-watch-paths.mjs --service dev-erp
node --test scripts/ci/*.test.mjs
```

The generator does not mutate Railway. Railway patterns use gitignore syntax, anchored at the repository root even when a service has its own root directory. Apply the generated watchPatterns in each Git-connected service's Settings > Build > Watch Paths after reviewing the currently deployed branch/config. Preserve existing build/start/predeploy commands, secrets, volumes and healthchecks. Never accept unrelated staged changes.

## Watch paths in config files

TTNGH API keeps its watch paths in `services/ttngh-api/railway.json` (`build.watchPatterns`), where a test keeps them equal to the generator's output. Railway applies a config file over the dashboard settings, and each environment reads the file from the branch it deploys. A change therefore reaches staging when it merges into `develop`, and production only when it reaches `main`. After a merge, confirm in the commit's GitHub statuses that an unrelated commit shows "No deployment needed" for TTNGH API, and that a TTNGH API change still deploys. If Railway does not read this file for a service, the setting has no effect, and the dashboard value still applies.

## Inventory (2026-12-14)

| Project | Service | Environment | Profile |
| --- | --- | --- | --- |
| baaba | dev | production | dev-erp |
| baaba | Faako API | production | faako-api |
| baaba | REEBS API | staging, production | reebs-api |
| baaba | Service | staging, production | reebs-analytics |
| stroane | Stroane Dev API, Staging API, Prod API | dev, staging, production | stroane-api |
| TTNGH | TTNGH API | staging, production | ttngh-api |
| twe | TWE_API | staging, production | twe-api |
| twe | twe-publication-worker / twe-publication-worker-RQ4K | staging, production | twe-publication-worker |
| twe | TWE_NOTIFICATION_WORKER-gy8J | production | twe-notification-worker |

All audited JavaScript services use explicit workspace-specific start commands on Railpack. The isolated analytics container uses its own service root. The legacy root Nixpacks launcher must receive RAILWAY_WORKSPACE (or a supported alias); it no longer silently starts Dev ERP. Review additional or newly created services before using this launcher.

## Safety and validation

- Shared lockfile and workspace configuration changes intentionally affect all JavaScript services.
- TWE API builds the CMS portal and imports an approved public release file from the website. Both are explicit workspace dependencies. Worker profiles conservatively inherit the API closure until their runtime import boundaries are independently verified.
- TTNGH API is a pnpm workspace under services/, not the public website.
- Dev ERP and REEBS Railway currently run full frontend build commands. Do not remove those builds or exclude frontend paths before verifying all runtime assets/imports and testing a backend-only release. Stroane shares frontend/backend workspace as well.
- Check TTNGH staging's pending settings independently; do not commit them as part of watch-path changes. Analytics staging and Stroane dev currently track main; preserve branch bindings until separately approved.
- Apply staging first, verify app-only, shared-dependency, migration and docs-only changes in deployment history. Confirm correct CI and deployment outcomes before changing production watch paths.
- Cloudflare Pages watch paths remain separate; see affected-app-ci-cloudflare.md. CMS publication hooks remain unaffected.

Reference: https://docs.railway.com/builds/build-configuration#configure-watch-paths
