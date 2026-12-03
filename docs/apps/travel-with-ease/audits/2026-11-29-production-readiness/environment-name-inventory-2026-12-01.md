# Hosted environment-name inventory — 1 December 2026

This is a name-only inventory. No secret values were requested, displayed or
stored. Railway returned redacted variable names for the TWE API, notification
worker, publication worker and PostgreSQL service in staging and production.

## Confirmed service placement

- Staging uses `TWE_API`, `TWE_NOTIFICATION_WORKER` and
  `twe-publication-worker`; the suffixed worker services contain only Railway
  reference variables there.
- Production uses `TWE_API`, `TWE_NOTIFICATION_WORKER-gy8J` and
  `twe-publication-worker-RQ4K`; the unsuffixed worker services contain only
  Railway reference variables there.
- The apparently duplicated worker names are therefore environment-specific
  service instances, not two active workers in one environment.

## Consumer review

Repository-wide source search confirms these hosted names are obsolete or
non-consumed by the current TWE runtime:

| Name | Hosted location | Evidence and disposition |
|---|---|---|
| `TWE_EMAIL_RECIPIENT` | Staging API | Explicitly documented as obsolete; tests prove it is ignored. Remove after the current candidate is deployed. |
| `TWE_EMAIL_TEST_RECIPIENTS` | Staging API | Explicitly documented as obsolete; tests prove it is ignored. Remove after the current candidate is deployed. |
| `TWE_EMAIL_NOTIFICATION_TO` | Both APIs | No application consumer. Staff delivery uses the environment-bound mailbox in `src/notifications/resend.js`. Remove after provider delivery acceptance. |
| `TWE_EMAIL_REPLY_TO` | Both APIs | No application consumer and no reply-to field is emitted. Remove after provider delivery acceptance. |
| `TWE_DEMO_ORIGIN` | Staging API | The historical public demo route was removed; the cleanup record already requires deletion. Remove after the current candidate is deployed. |
| `TWE_STAGING_PORTAL_DEMO_ENABLED` | Staging API | Historical demo flag with no current runtime consumer. Remove after the current candidate is deployed. |
| `TWE_RELEASE_SHA` | Both APIs | Railway-linked runtime identity comes from Railway's immutable Git metadata; a manual release SHA is deliberately ignored for hosted acceptance. Remove after confirming the deployed candidate reports Railway source identity. |

`VITE_API_BASE_URL` remains intentionally empty on the hosted API build. The
portal build rejects a non-empty hosted value because staff sessions are
same-origin; its presence is not evidence of a separate browser API origin.

The following groups remain active contracts and must not be removed merely
because they are absent from a simple `process.env` search: database/runtime
roles, Access identity, exact origins, Pages publication, R2 media, Google
Drive OAuth, Turnstile, Resend, invitation-delivery, currency-display and
environment/organisation identity settings. Their readers accept an injected
environment object and are covered by focused tests.

## Safe removal gate

Variable deletion is intentionally deferred until the candidate containing
this inventory is deployed and the relevant hosted acceptance has passed.
Removing a name from Railway is an operational mutation, not a source-code
fix. Delete only the seven names listed above, one environment/service at a
time, without changing any value, then verify readiness, publication identity,
notification delivery and the provider variable list. Roll back by restoring
the prior provider configuration from the approved deployment record; never
copy values between staging and production.
