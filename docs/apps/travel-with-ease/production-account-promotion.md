# Selective production staff account promotion

Only the approved developer Superadmin and client Owner may migrate. Each must sign into staging as the existing active account, then sign into production with the same approved Google email. The export is signed with a release-specific HMAC key and bound to verified staging and production scope, role, account ID and private profile. The production identity is independently verified by Cloudflare Access and supplies its own issuer, audience and subject. No staging JWT, cookie, session, invitation, support grant, test account, audit history or tutorial completion is transferred. The user ID and deterministic staff reference are preserved; tutorial progress begins fresh.

## Operator procedure

After final reviewed staging and production deployments (keep the public holding page), verify the production staff inventory is empty and both staging roles are correct. Use a new random 32-byte base64url key (43 characters) dedicated to this migration. Store it server-side only in TWE_ACCOUNT_PROMOTION_KEY on the staging and production API; never paste it in chat, code, screenshots or logs. Set identical TWE_ACCOUNT_PROMOTION_CONFIG JSON on those two services:

```json
{
  "source": {"organisationId":"<staging UUID>","issuer":"<staging Access issuer>","audience":"<staging Access AUD>"},
  "target": {"organisationId":"<production UUID>","issuer":"<production Access issuer>","audience":"<production Access AUD>"},
  "expiresAt":"<UTC ISO timestamp within 24 hours>",
  "approvalReference":"<reviewed release reference>"
}
```

Use exact configured environment values, distinct audiences and no initial-superadmin authorization variables during migration. Each approved user opens **Profile & settings → Account settings → Move account to production → Export my account**. Keep the downloaded JSON private; it contains profile data and is not an authentication credential by itself. In production sign in through existing Access and select **Import my account**, choose the file and confirm. Import the developer first, then the Owner. No overwrite or role input is supported. Any existing production staff or prior bootstrap prevents the developer import; the Owner import requires exactly the migrated active Superadmin. Audit records and the shared invitation lock prevent replay and concurrent conflicting imports.

Verify both fresh production sessions and roles, then remove both promotion variables from both services and securely delete the files. Continue with approved content promotion using the production Superadmin actor ID. Keep the separately implemented initial Superadmin setup for fresh installs; do not enable it during this migration. No account import or live test is authorized by this document alone.
