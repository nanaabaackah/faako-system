# Reviewed Drive legal baseline reconciliation (7 December 2026)

The initial production promotion guard correctly rejected a verified staging snapshot whose retained baseline predates the 3 December Drive disclosures (cdd7e80). The code-release coordinator retained the old manifest even when source code changed.

This correction explicitly pins the complete previous and next approved baseline digests. Only that exact transition is eligible. CMS overrides, media, revisions and historical manifests are not rewritten. If a legal override is unpublished or conflicts with a required updated disclosure, review and save the legal pages in the CMS, then publish the reviewed whole website on staging. Other baseline differences are not automatically reconciled.

The export CLI now refuses a mismatched verified baseline before writing a bundle. Keep production publication stopped until a new staging publication is verified, the fresh bundle is reviewed and fingerprinted, production has the reviewed code, and the import and public launch are separately authorized. Recheck the effective public Terms and Privacy disclosures; do not edit the bundle or bypass the importer. 
