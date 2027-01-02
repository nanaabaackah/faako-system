# Delivery acceptance: proposals, Travel Packs and feedback (1.1.3)

This is how to check, by hand, that every client email works end to end:
send, access code, open, respond, resend, expiry and revoke. Part 1 is the full
staging script. Part 2 is a short production check using only the Owner's own
email addresses. Tick each line as it passes; note the request reference shown
in any error.

The same journey runs automatically against an isolated PostgreSQL database on
every change (`test/integration/delivery-journey-checks.js`). It goes through
the real email outboxes (with a capturing sender) and the real public client
routes. The automated run is what covers expiry; nobody needs to wait days on
staging.

## Before you start

- The switches in the [service checklist](./env.md#service-checklist-113) are
  on for the environment, on **both** the API and the notification worker.
- The Terms page is **published** (Pages › Terms). Proposals carry the
  published Terms and cannot be sent without them.
- Staging sends every client email to `testing@travelwitheasegh.com`, with
  `[STAGING]` at the start of the subject. Open that mailbox before starting.
- Use only made-up names and trips on staging.

## Part 1: staging script

### A. Proposal

Create a group proposal (two travellers with made-up addresses), approve it
and lock the roster.

| # | Do | Expect | Pass |
|---|---|---|---|
| A1 | Press **Send** | Two client emails and a staff copy arrive in the test mailbox within a minute. The staff copy has no client link. | ☐ |
| A2 | Open traveller A's link | The page asks for an email code and shows nothing of the trip yet | ☐ |
| A3 | Request a code | One code email arrives | ☐ |
| A4 | Enter a wrong code | "The verification code is invalid or expired." | ☐ |
| A5 | Enter the right code | The proposal opens. "Read proposal terms" matches the published Terms page. | ☐ |
| A6 | Accept | The CMS shows traveller A as accepted | ☐ |
| A7 | In the CMS, **Resend** traveller B | A new email arrives with the same link. A browser that already verified opens it straight away. | ☐ |
| A8 | **Regenerate** traveller B | A new link arrives. The old link no longer opens. | ☐ |
| A9 | **Revoke** traveller B | The new link stops working at once | ☐ |
| A10 | Request a code twice within a minute | The second request asks you to wait | ☐ |

### B. Travel Pack

Create a Travel Pack with a future trip, record its planning fee as fully paid,
and approve it.

| # | Do | Expect | Pass |
|---|---|---|---|
| B1 | Send it to one made-up traveller | Client email and staff copy arrive. The pack shows as delivered. | ☐ |
| B2 | Open the link | It asks for an email code | ☐ |
| B3 | Request and enter the code | The pack opens with the right trip | ☐ |
| B4 | **Resend** | A new email arrives with the same link, which still opens | ☐ |
| B5 | **Regenerate** | A new link arrives. The old one no longer opens. | ☐ |
| B6 | **Revoke** | The link stops working at once | ☐ |

### C. Feedback

Use a trip that has ended (Feedback & Reviews › **Request feedback**, or the
trip's feedback panel).

| # | Do | Expect | Pass |
|---|---|---|---|
| C1 | Request feedback for a made-up traveller | One feedback email arrives | ☐ |
| C2 | Open the link | The form shows the trip name; no code is needed | ☐ |
| C3 | Submit a rating and review | A thank-you message appears. The CMS shows the response. | ☐ |
| C4 | Open the link again and change the answer | The CMS shows the correction | ☐ |
| C5 | Change one character in the link and open it | "Link unavailable: This feedback link has expired or been replaced." | ☐ |

### D. Expiry (automated)

- Proposal links last 7 days from sending.
- Travel Pack links last until 8 days after the trip ends.
- Feedback links last for the days set in Feedback & Reviews settings.

The automated journey moves each date into the past and checks that the link is
refused, even in a browser that already verified. On staging, an older link in
the test mailbox can confirm the same: it should be refused.

## Part 2: production check (Owner's own email only)

Never use a client's address or a real trip. Every step below creates ordinary
production records. Give them a title starting with **TEST – Owner check** so
they are easy to recognise. They stay in the audit history; that is expected.

1. **Terms.** Check that the Terms page on the live website is the wording
   you want clients to accept.
2. **Proposal.** Create a group proposal titled "TEST – Owner check". Add two
   travellers, both addresses **you** control (for example your own address and
   `info@travelwitheasegh.com`). Approve it, lock the roster and send. Open one
   email, request the code, open the proposal, check the terms, and accept.
   Then **Revoke** both links.
3. **Travel Pack.** Create a pack titled "TEST – Owner check" with a future
   trip. Set its planning fee to 0 (so it counts as fully paid), approve it,
   and send it to your own address. Open it with the code. Then **Revoke** the
   link.
4. **Feedback.** Request feedback for yourself on a made-up ended trip
   ("TEST – Owner check"). Open the link, submit, and don't give consent to
   publish.
5. **Tidy up.** Cancel both test trips in Closeout with the reason "Owner
   delivery check", so they drop out of the working lists.
6. **Logs.** Ask for the worker and API logs to be checked for
   `delivery_failed` or `configuration_invalid` events. The logs hold no
   addresses or links, only event names and request IDs.

If any step fails, stop, note the request reference and don't retry sends
repeatedly. Each retry sends a real email.
