# TWE 1.1.0 release plan

Date: 30 December 2026. Status: **released**. #437 merged to main on
30 December 2026 as `f5863a342`, tagged `twe-v1.1.0`. Production applied
migrations 025–052 and the API and both workers run 1.1.0. The public website
moves to 1.1.0 at the next Owner publish from the CMS (production builds come
from the publication worker, not from Git). Before this, production ran TWE
1.0.1 (tag `twe-v1.0.1`) on database migration 024.

The owner chose to release in two pull requests (30 December 2026):

1. **Shared packages first** (#434): `@faako/ui`, `@faako/validation` (zod 4)
   and `@faako/theme` go to main on their own, with the zod 4 move of their
   consumers. TWE production keeps 1.0.1 code, rebuilt on the new packages.
2. **TWE 1.1.0** (this release): the TWE API, CMS and website exactly as on
   `develop`, the TWE docs, decision records, CI workflow and local demo
   launcher, and version 1.1.0.

Nothing from other apps' unreleased work on `develop` is included. The
Railway launcher change, the root dependency overrides and other apps' docs
stay on `develop`.

## What 1.1.0 contains

The v1.1 work merged into `develop` since 1.0.1:

- **Travel plans:**
  - proposals and Travel Packs, with guided proposal-to-pack conversion;
  - amendments, with stable client links;
  - the generated PDF;
  - the phase 7 document redesign and flight tickets;
  - time zones.
- **Enquiries:** search, prefill, the detailed questionnaire per service,
  questionnaire invitations, and group-only proposals with trip types.
- **Client documents:** proposal sharing and verification, and Travel Pack
  delivery and verification.
- **Payments:** fee terms, deposits and payments; overpayments, credit,
  refunds and refund reversal; the credit email to the client.
- **Feedback and reviews:** post-trip feedback with the reviews row on the
  website.
- **CMS:**
  - the menu grouped into Travel, Website and Administration;
  - the "Needs attention" dashboard, including "Credit to resolve";
  - next-step buttons;
  - the 9 transactional email templates;
  - the brand system, with self-hosted fonts;
  - the "Group trip" switch for scratch and template packs.
- **Data retention:** count-only until enabled.

See [travel-plans-v1.1.md](./travel-plans-v1.1.md) and
[post-trip-feedback-v1.1.md](./post-trip-feedback-v1.1.md).

## Database migrations

Production applies **025 to 052** (28 migrations) in order. The API's Railway
pre-deploy step (`db:deploy`) runs them before the new API starts. All are
additive. They are the same files staging has run: staging applied 049–050 on
29 December and 051–052 on 30 December 2026.

Before merging, the owner confirms a production database backup point.

## Production configuration (owner, before merging)

v1.1 reads these API variables. Production has none of them except
`TWE_RESEND_WEBHOOK_SECRET`. Secrets are generated and entered by the owner,
never in chat, email or the repository.

| Variable | Needed for | On staging |
| --- | --- | --- |
| `TWE_PROPOSAL_SHARING_SECRET` | Proposal links (secret) | Set |
| `TWE_PROPOSAL_SHARING_ENABLED`, `TWE_PROPOSAL_CLIENT_ENABLED`, `TWE_PROPOSAL_DELIVERY_ENABLED` | Sharing and sending proposals | Set |
| `TWE_PROPOSAL_TERMS_TEXT`, `TWE_PROPOSAL_TERMS_VERSION` | Terms shown on proposals | Set |
| `TWE_PACK_CLIENT_ENABLED`, `TWE_PACK_DELIVERY_ENABLED` | Travel Pack links and delivery | Set |
| `TWE_FEEDBACK_LINK_SECRET`, `TWE_FEEDBACK_ENABLED` | Post-trip feedback | Set |
| `TWE_RETENTION_ENABLED`, `TWE_VERIFICATION_RETENTION_ENABLED` | Data retention (count-only until set) | Retention set |
| `TWE_DOCUMENT_R2_ACCOUNT_ID`, `TWE_DOCUMENT_R2_ACCESS_KEY_ID`, `TWE_DOCUMENT_R2_SECRET_ACCESS_KEY`, `TWE_DOCUMENT_R2_PRIVATE_BUCKET` | Private pack documents | Not set |

Features whose switches are unset stay off in production; nothing fails at
start-up. `TWE_PACK_STAGING_ACCEPTANCE_ENABLED` is staging-only and must not
be set in production.

**Decision needed: Travel Pack delivery in production.** `readPackDeliveryConfig`
(`travel-plans/pack-outbox.js`) returns nothing unless `APP_ENV` is `staging`
and `TWE_PACK_STAGING_ACCEPTANCE_ENABLED` is set. Its comment reads "Production
remains fail-closed regardless of environment flags until a separate reviewed
production release". As built, production staff can prepare, approve and pay
for Travel Packs, but cannot send them or create pack links, and once a pack
has been delivered its updates cannot be published. Proposals are not affected.
Enabling pack delivery in production needs a reviewed code change and its own
acceptance.

**Open item:** the owner decided booking-attachment uploads are required at
launch. Uploads remain off until the hosted Gateway inspection is accepted,
and the private document bucket is not configured on staging or production.

## Promotion gates

1. #434 (shared packages) is merged, and every rebuilt production app has been
   checked.
2. Staging acceptance of `develop` by the owner. This includes:
   - one credit email that arrives in the test mailbox;
   - one proposal and one Travel Pack link opened by a test client;
   - a refund and its reversal;
   - the dashboard lists.
3. All required checks pass on this pull request's exact head.
4. Production backup point confirmed and production variables set.
5. The owner approves the merge.

## After merging (verification)

- The API deployment finishes, with `db:deploy` reporting migrations 025–052.
- `/readyz` is healthy.
- The website's `/twe-version.json` and the API report 1.1.0.
- CMS sign-in works, and the dashboard and a pack's payments panel load.
- No public page changes except the reviews row.
- Tag `twe-v1.1.0` on the merge commit.

## Rollback

- **Code first:** revert the release merge on main.
- **Schema:** migrations stay. The 1.0.1 code does not read the travel plan,
  payment or feedback tables. On the tables it does use, the new columns are
  nullable or have defaults (`enquiries`, `staff_users`,
  `notification_outbox`), and the email template slug check only widens.
  1.0.1 inserts into the notification outbox without `ON CONFLICT`, so the
  per-event unique key from migration 041 does not affect it.
- Work recorded in 1.1.0 (plans, payments, feedback) stays in the database
  and reappears when 1.1.0 is redeployed.
- Each migration file states its own rollback.
