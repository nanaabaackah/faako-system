# ADR: TWE enquiry and communications foundation

Status: Accepted for incremental v1.1.0 implementation

Date: 13 December 2026

## Context

Travel Plan delivery now depends on a stronger enquiry workspace, independently
managed detailed questionnaires and central email delivery evidence. The current
implementation stores questionnaire completion inside enquiry JSON,
`notification_outbox` is unique to one acknowledgement per enquiry, and staff
invitation delivery uses a separate table. Reusing either delivery table as the
cross-product history would conflate queue state with durable communication
history and would not support Travel Plans, questionnaires or later resends.

Faako also has a documented target token architecture but no implemented shared
spacing scale. TWE currently owns three local spacing aliases and existing
applications contain many compatible raw values.

## Decision

1. Keep enquiry, questionnaire and Travel Plan statuses independent.
   Archiving uses `archived_at`, not a new enquiry status.
2. Add immutable enquiry revisions for authorised corrections. Preserve the
   original public submission and record actor, reason, request ID and timestamp
   for each staff correction.
3. Model questionnaire assignments separately from their definitions and
   submissions. Each assignment owns its selected form/version, secure-link
   generation, revocation and delivery state. Submissions and staff corrections
   are append-only revisions.
4. Prepopulate Travel Plans from linked enquiries on the server. The existing
   source enquiry foreign key remains authoritative; the browser may present the
   projection but may not define the relationship.
5. Add one tenant-scoped communication model for all business email. A message
   records its business-record association, recipient metadata, template and
   provider IDs. Append-only provider events record verified webhook history.
   Existing enquiry and invitation queues remain delivery mechanisms and migrate
   incrementally to create communication records.
6. Reduce out-of-order provider events through an explicit precedence/state
   policy while retaining the complete event timeline. Duplicate webhook events
   are ignored by provider event ID. A later-arriving older event never erases a
   newer terminal outcome.
7. Host the Resend webhook in the existing TWE API. Verify the raw request body
   and Svix headers before parsing or persistence. Do not add polling or another
   Railway service.
8. Keep open/click tracking outside this implementation until privacy, proxy,
   secure-link and accuracy impacts are separately approved.
9. Implement the canonical spacing scale in `@faako/theme` as
   `--sys-space-*`: 4, 8, 12, 16, 24, 32, 40, 48, 64, 80 and 96px, plus zero.
   Shared UI and new work consume those tokens. Existing applications migrate
   progressively with visual verification; no mass rewrite is authorised.

## Security and retention

- Every table is organisation-scoped and all staff mutations require existing
  server-authoritative permissions, CSRF protection and audit records.
- Questionnaire and enquiry corrections never overwrite original responses.
- Secure links store hashes or identifiers, not reusable plaintext secrets, and
  support expiry and revocation.
- Communication history stores operational metadata and bounded failure detail,
  not retained full email bodies. Existing payload clearing remains in force.
- Webhook secrets are server-only and distinct for staging and production.
- Logs remain redacted and reuse the current request ID.

## Configuration

- `TWE_RESEND_WEBHOOK_SECRET`: environment-specific Resend/Svix signing secret.
- Separate Resend webhook registrations for staging and production API origins.
- Initial subscribed events: `email.sent`, `email.delivered`,
  `email.delivery_delayed`, `email.bounced`, `email.failed`,
  `email.suppressed` and `email.complained`.
- Open and click events are deliberately excluded.

## Consequences

- Additive migrations and compatibility adapters are required before new UI.
- Existing acknowledgement and invitation delivery continue during adoption.
- Enquiry Details becomes the composition surface for linked questionnaires,
  Travel Plans, communications and audit activity without merging their states.
- Dashboard alerts derive from the same communication failure records and must
  not create duplicate toast/notification feedback.
- Staging must verify raw-body signatures, duplicate delivery, replay and
  out-of-order event handling before production webhook registration.

## Implementation evidence

Migration 026 implements the additive tenant-scoped enquiry version/archive,
immutable enquiry/questionnaire history and communication delivery-event data
boundaries. The staff API and portal now implement enquiry correction with a
required reason, optimistic version checks, archive/restore, archived filtering
and visible correction history. Existing enquiry workflow status remains
independent and all mutations retain the existing permission, CSRF and audit
boundaries.

The existing enquiry outbox now records its customer and staff provider message
IDs as tenant- and environment-scoped communication messages. The TWE API hosts
the raw-body verified Resend route, enforces signature freshness, stores
idempotent immutable delivery events and deterministically reduces replayed or
out-of-order events. A valid event racing the provider-ID commit receives a
temporary failure for Resend retry rather than being acknowledged and lost.

Questionnaire lifecycle routes, linked-record activity, centralized email
queries/UI and the remaining Staff Access/Travel Plan sender integrations remain
planned. Local verification does not claim hosted webhook receipt or production
acceptance.

