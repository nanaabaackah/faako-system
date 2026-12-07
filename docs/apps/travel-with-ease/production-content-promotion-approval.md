# Production content promotion between isolated organisations

Staging and production can use different organisation UUIDs. Do not change either deployed UUID or database identity. The production import command accepts an explicit, one-time approval for the exact reviewed bundle via `TWE_CONTENT_PROMOTION_APPROVAL` on the production API. For example:

```json
{"sourceOrganisationId":"<staging UUID>","targetOrganisationId":"<production UUID>","fingerprint":"<64-character offline validated bundle fingerprint>"}
```

Use the actual staging UUID and production UUID, and the exact fingerprint returned by the offline dry run. This is distinct from staff account migration authorization; the account migration variables may be removed after verified staff import. The approved source, destination and fingerprint must match before any database transaction or object storage write. Without approval, the original same-organisation guard remains. Do not weaken the existing live release baseline check, production database identity, active actor, no-overwrite checks, or R2 environment scope. Transfer the bundle privately, verify the fingerprint again in production, then obtain explicit import approval. Remove the temporary content approval after verified import. A changed bundle requires renewed approval.

Production release still requires independent live Access policy review, target inventory and recovery evidence. This document is not cutover approval.
