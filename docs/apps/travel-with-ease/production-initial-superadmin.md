# Production first-run Superadmin activation

The existing portal activation screen offers one-time setup to the verified developer identity only. Ordinary Owner/Editor invitations and staging handover are unchanged. No JWT extraction, password or SQL console is required.

After reviewed deployment, confirm an empty production staff inventory. Set these server-only Railway variables together on production TWE_API:

- `TWE_INITIAL_SUPERADMIN_SUBJECT`: exact independently verified production Access subject (not email).
- `TWE_INITIAL_SUPERADMIN_EXPIRES_AT`: UTC ISO-8601 timestamp no more than one hour ahead.
- `TWE_INITIAL_SUPERADMIN_APPROVAL_REF`: approved operational ticket/reference.

Sign in through Cloudflare Access and select **Activate Superadmin account**. The fixed-role transaction checks issuer, audience, signed developer email, subject, expiry, tenant/environment identity and the shared invitation advisory lock. Any existing staff record or prior initial Superadmin audit closes setup. Role and audit records are persisted atomically; normal local session exchange remains mandatory. The explicit origin/header check and verified assertion apply. No role is accepted from the browser. Remove all three setup variables immediately after acceptance. Keep Cloudflare Access and independent MFA unchanged. The reviewed shell fallback remains unchanged.

Verify Superadmin permissions, then invite the client as Owner via existing staff invitations. Do not promote content until production role and environment checks pass. Never delete staff or audit history to reopen setup.
