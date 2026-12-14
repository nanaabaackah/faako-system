# Native form controls adoption audit

Status: incremental migration, not exhaustive. Initial inventory from repository code searches, reviewed against develop and the shared-controls branch. Do not equate native HTML semantics with unstyled UI.

| Application / area | Findings | Disposition |
| --- | --- | --- |
| Shared UI | ERP table selection | Migrated to Checkbox; retain table ownership of selected IDs and row navigation. |
| UI Workbench | New shared field examples | Implemented; browser acceptance pending. |
| Dev ERP | Settings, reports, accounting, invoicing, proposals | Settings migrated. Remaining controls require workflow review. |
| TWE portal | Intake preview, media library, sign-in, profile, activation, Travel Plans | Shared intake choices and preview consent, package occasions/group-friendly, footer visibility, media/crop, profile photo, sign-in and account migration picker migrated. Existing upload transport retained. Travel Plans belongs to PR 317. |
| TWE website | Intake, detailed questionnaire, consent, cookie notice | Choice questions, flexible dates and required consent migrated; static Astro cookie dialog uses shared CSS with existing native inputs, no added hydration. Browser verification remains pending. |
| REEBS portal | Rental table selection, roles, login, documents, customer forms, settings | Rental selection migrated. Other controls pending. |
| REEBS website | Checkout, booking, shop, authentication | Pending. Verify native required validation and payment/booking semantics. |
| Faako website | Signup, client setup, consent | Pending. Consent changes require explicit verification. |
| Stroane | Inventory, customer directory, profile, consent | Pending. Preserve native date/time persistence and upload behavior. |
| TTNGH | Astro contact form | Pending; prefer framework-neutral styling where hydration is unnecessary. |
| Portfolio | Consent banner | Pending. Avoid introducing React solely for a checkbox. |

## Adoption gates

- Preserve input name, value, checked/defaultChecked, required, disabled, form reset, accessible name, keyboard behavior and existing callbacks.
- Retain specialized upload transports and server-side validation. TWE already uses XHR transfer progress and a distinct server-processing stage; no duplicate transport or simulated progress. Cancellation is not yet exposed by the TWE transport.
- Match each application's theme and verify contrast, focus, mobile, forced-colors and dark mode.
- Test bulk selection, row event isolation, conditional questionnaire validation, consent and sign-in FormData, file reset, and date/time persistence.
- Remove obsolete styles only after verifying consumers.
- Complete full inventory with local repository search and browser tests. GitHub search is not exhaustive and may index the default branch.

## Integration

PR 319 targets develop independently of PR 317. Integrate shared controls into Travel Plans after both branches have the shared package available; resolve overlapping portal changes without losing either PR's functionality. No production promotion is part of this work.
