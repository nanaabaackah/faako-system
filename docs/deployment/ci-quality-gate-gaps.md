# CI quality-gate gaps

Updated: 2026-12-28. This replaces the July 2026 version, which described a Stroane-only workflow that no longer exists.

## Current coverage

Every pull request and every push to `develop` and `main` runs `.github/workflows/monorepo-ci.yml` and `.github/workflows/travel-with-ease-foundation.yml`. Branch rules on `main` and `develop` require their two aggregate checks, `Required monorepo checks` and `Required TWE checks`. Each aggregate fails if any job that applied to the change failed, and passes when a job was skipped because the change didn't affect it.

`scripts/ci/affected-surfaces.mjs` decides which jobs apply, from the files changed and the workspace graph in `scripts/workspace-graph.mjs`. A change to a shared package selects every app and service that depends on it. Changes to root build configuration select everything, and so does a missing or unreachable base commit.

| Job | Runs when | What it runs |
| --- | --- | --- |
| Repository hygiene | Always | Hygiene check and a secret scan of the change |
| Affected JavaScript quality gates | Any JavaScript app, service or package is affected | `turbo run build`, then `lint typecheck test`, both `--affected`; security gate, monitoring, project registry and hosting checks |
| Shared Analytics quality gates | The Python analytics service is affected | ruff, mypy and pytest |
| Public-site browser smoke | Faako Website or REEBS Website is affected | Build, preview and a browser smoke test of each |
| REEBS Portal browser smoke | REEBS Portal is affected | Builds the portal against a closed local port, serves it with `vite preview` and runs `tests/v1-smoke.spec.ts`: sign-in, the four v1 modules, an inactive-module redirect, desktop and mobile. Every `/api` call comes from synthetic fixtures and every other off-machine request is aborted |
| REEBS Water isolated browser regressions | REEBS Water is affected | Water browser suite |
| Dev ERP browser regressions | Dev ERP is affected | Dev ERP browser suite |
| TTNGH website and Studio | The TTNGH site or Studio is affected | Site build, SEO check, Studio build, and homepage, consistency and performance browser checks |
| TTNGH API | TTNGH API is affected | API tests, and database tests against a disposable PostgreSQL |
| TWE foundation | Any TWE workspace or dependency is affected | Lint, tests, builds, local workspace acceptance and PostgreSQL integration tests |
| TWE browser acceptance (3 parallel jobs) | As above | All 10 TWE browser acceptance scripts |

## Remaining gaps

1. **No browser suite runs in CI for Stroane, Portfolio or Faako ERP, and REEBS Portal has only the v1 smoke.** Stroane's suite and the portal's older specs (`test:e2e`) need isolated API and database fixtures before CI can run them.
2. **REEBS Website's `sitemap:check` doesn't run in CI**, so a stale committed sitemap can still merge.
3. **Dependency advisories aren't gated in CI.** `pnpm security:deps` runs locally but not in a required job. Triage the current advisories before making it blocking.
4. **Deployments are checked after merging, not before.** Cloudflare and Railway build after GitHub CI finishes. Use `scripts/ci/deployment-report.mjs` and the providers' failure notifications; see `release-verification.md`.
5. **Most hosting settings live outside the repository.** Cloudflare watch paths, preview environment variables and most Railway settings are dashboard-only; only TTNGH API's Railway watch paths are in a config file. A dashboard change isn't reviewed in a pull request.

## Adding an app

Add its workspace under `apps/` or `services/`, and `affected-surfaces.mjs` and the JavaScript gates pick it up automatically. A browser suite or database tests need their own job in `monorepo-ci.yml`, and that job must be added to `required-checks`: a job left out of `required-checks` can fail without blocking a merge.
