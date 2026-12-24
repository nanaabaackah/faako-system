# Active deployment documentation index

| Deployable surface | Hosting model | Runbook |
| --- | --- | --- |
| byNana Portfolio | Cloudflare Pages static Astro | `bynana-portfolio.md` |
| Faako Website | Cloudflare Pages static Astro | `faako-website.md` |
| REEBS Website | Cloudflare Pages static Astro | `reebs-website.md` |
| Stroane storefront | Static Vite surface | `stroane-web.md` |
| Stroane admin/API | Static Vite admin + Railway API/database | `stroane-admin.md` |
| Dev ERP | Static Vite frontend + Railway Express/Prisma service | `dev-erp.md` |
| Faako API | Railway Express/Prisma service | `faako-api.md` |
| Faako ERP | Vite demo/operational surface; production promotion not approved | `faako-erp.md` |
| REEBS Portal/API | Static Vite portal + Railway Express/Prisma service | `reebs-portal.md` |
| Faako Analytics | Railway/private containerised FastAPI service; REEBS compatibility path retained | `shared-analytics-service.md` |

System Starter and UI Workbench are internal reference tooling and have no default production deployment. TTNGH public website and API are tracked under `apps/ttngh` and `services/ttngh-api`. TWE uses separate web, CMS portal, API and worker deployment surfaces. See [Railway dependency-aware watch paths](railway-watch-paths.md) for the live Git-connected service inventory.
