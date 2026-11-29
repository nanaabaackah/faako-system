# Production authentication diagnostic and activation plan

## Current finding

Production authentication remains a P0 blocker. The audit verified only the unauthenticated perimeter:

- `portal.travelwitheasegh.com` resolves through Cloudflare and redirects to a distinct Access login application.
- `api.travelwitheasegh.com/healthz` and `/readyz` return success.
- Railway reports the production API and both production worker variants live from `main`.
- The API validates Access with exact RS256 issuer/audience, binds the local session to issuer/subject/audience, uses a `__Host-` Secure/HttpOnly/SameSite=Lax cookie, requires a current Access assertion, enforces CSRF and server-side permissions, and validates exact Host/Origin on the embedded portal.
- Production has Access configuration variable names, but value presence does not prove correctness.
- Production does not have a setup-operator subject configured. No conclusion can be drawn until the production staff inventory is read.

No approved production identity was used, so successful authentication, MFA, account inventory, policy scope, owner status and post-Access origin routing are not verified.

## Likely fault boundaries

1. Cloudflare Access application hostname, audience, IdP or policy does not include every intended account/MFA rule.
2. The Access identity passes, but no active local staff row matches the immutable issuer/subject/audience/environment/organisation binding.
3. Invitation is email-bound but the verified Access email/account differs from the intended identity.
4. Access logout and local session logout are not both completed during account switching.
5. Portal host/origin or forwarded assertion is lost/mismatched after Access at the production route.
6. The local session cookie is not accepted across a redirect because the actual route differs from the configured origin.

Email alone must not be used to correct or elevate any of these bindings.

## Read-only diagnostic sequence

Perform this with an authorised operator and redact subjects/audiences from shared output:

1. Export the production Access application and policy metadata: hostname, exact audience, team issuer, IdP, include/exclude/require rules, MFA condition and session duration. Compare structure—not credentials or identities—with staging.
2. Confirm DNS/TLS and the post-Access origin route serves the embedded portal assets and same-origin `/api/auth/status`; confirm the direct Railway/API host cannot serve an unprotected portal.
3. Query the production organisation, staff, invitation and session tables through the approved read-only diagnostic path. Record counts/status/role/binding consistency only.
4. For each approved test identity, correlate one request ID with fixed safe reason codes across Access verification, activation preview/claim, session exchange and authorization. Never log JWTs, cookies, invitation codes or raw provider responses.
5. Determine whether the approved Superadmin and Owner already exist and are active. Only then choose recovery, correction, invitation or bootstrap.
6. Verify production DB runtime role can read/write the normal auth/session tables and that migration inventory is current; do not grant migration privilege to runtime.

## Secure provisioning decision

| Observed state | Approved action |
|---|---|
| Active correct Superadmin and Owner bindings | Do not enable installer. Use normal sign-in and Owner invitation for Editor. |
| Superadmin exists; Owner missing | Owner creates an email-bound invitation after both sides authenticate through production Access. |
| Initial organisation has no privileged staff | Temporarily configure the approved setup operator, run the existing audited bootstrap with a verified production Access assertion and approval reference, then remove the temporary authorization. |
| Identity exists with wrong immutable binding | Use an approved, audited correction/recovery procedure after proving old/new identities; revoke sessions. Do not match by email alone. |
| Access policy denies the intended identity | Correct the production Access policy/IdP/MFA requirement; do not weaken application validation. |

The existing bootstrap and invitation mechanisms must be reused. Do not add public registration, passwords, a new auth provider, permanent installer power, automatic Owner assignment or an auth bypass.

## Account switching correction

The activation screen currently lets a user reset an invitation or recheck status, but it has no “Try another account” path. The correction should:

1. Revoke/end the local TWE session when one exists.
2. Redirect to the environment's Cloudflare Access logout path with a fixed same-site return target.
3. Explain that the user should choose the invited work account on the next sign-in.
4. Avoid provider-wide logout unless explicitly required and approved; clearly describe the scope.
5. Preserve no invitation secret in query parameters, logs or analytics.

## Hosted acceptance gate

All must be observed in production after separate approval:

- Approved Superadmin signs in with required MFA.
- Existing or initial Owner signs in and sees only authorised data.
- Owner invites an Editor; the exact invited identity activates and signs in.
- Wrong/unprovisioned identity receives a safe, actionable denial and can switch account.
- Disabled/revoked identity is denied and existing sessions are invalidated.
- Direct API/origin/alternate-host requests cannot bypass Access or application authorization.
- Session renewal, suspension/resume, expiry, single-device logout and all-device logout behave as documented.
- Temporary setup authority is absent after initial activation.
- No token, invitation code, staff subject or customer data appears in logs or browser URLs.
