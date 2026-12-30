# TWE 1.1.1 release plan

Date: 30 December 2026. Status: **released**. #440 merged to main on
30 December 2026 as `ceba8775a`, tagged `twe-v1.1.1`; the API and workers run
1.1.1. Pack delivery stays off until the owner sets the two production
switches below. Before this, production ran TWE 1.1.0 (tag `twe-v1.1.0`,
`f5863a342`) on migration 052.

## What 1.1.1 contains

**Travel Pack delivery in production** (#439). The owner decided on
30 December 2026 that Travel Packs must reach the intended client in
production. In 1.1.0, `readPackDeliveryConfig` allowed pack emails and client
links on staging only, so production staff could prepare, approve and take
payment for a pack but not send it.

- Production delivers when `TWE_PACK_DELIVERY_ENABLED=true` and
  `TWE_PACK_CLIENT_ENABLED=true`, and the link and email settings are complete
  (`TWE_PROPOSAL_SHARING_ENABLED`, `TWE_PROPOSAL_SHARING_SECRET`,
  `TWE_RESEND_API_KEY`, `TWE_EMAIL_FROM`). Incomplete settings keep delivery
  off; the API and worker log a warning and start normally.
- Production emails go to the pack's recipients. Staging is unchanged: it also
  needs `TWE_PACK_STAGING_ACCEPTANCE_ENABLED=true` and sends every email to the
  test mailbox.
- Packs are sent without booking attachments; uploads stay off.

No migrations, routes, permissions or dependencies change.

## Before merging

1. #439 is on staging (develop) and a staging pack send still goes to the
   test mailbox with "[STAGING]" in the subject.
2. All required checks pass on this pull request's exact head.
3. The owner approves the merge.

## After merging

- The TWE API and notification worker deploy on the merge commit; `/readyz` is
  healthy and the logs show no errors.
- The owner sets `TWE_PACK_DELIVERY_ENABLED=true` and
  `TWE_PACK_CLIENT_ENABLED=true` on the production TWE API and notification
  worker (with the link and email settings already in place).
- First send: a fully paid, approved pack whose recipient is the owner's own
  address. The email arrives without "[STAGING]", and the link opens the pack
  after the access code.
- The public website moves to 1.1.1 at the next Owner publish from the CMS.
- Tag `twe-v1.1.1` on the merge commit.

## Rollback

Unset `TWE_PACK_DELIVERY_ENABLED` to stop delivery at once, or revert the
merge on main. Either one also closes the client pack page, so links already
sent stop opening until delivery is switched back on; the links themselves
are not revoked and work again afterwards, within their expiry.
