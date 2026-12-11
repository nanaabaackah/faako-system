# Travel Plans v1.1.0 implementation record

Updated: 11 December 2026

This record distinguishes verified implementation from approved scope. It does
not claim staging or production acceptance.

## Approved product boundary

Travel Plans contains Proposals, Travel Packs, Templates and Resources. One
builder and rendering contract serves staff editing, the client microsite and
PDF output. Proposal-to-pack conversion preserves the approved proposal
revision and does not re-enter trip data. Travel Plan operations do not use the
public CMS publication pipeline.

## Foundation slice

The first implementation slice provides:

- strict versioned schemas for trip details, covers, itinerary, flights,
  accommodation, budgets, dining, transportation, recommendations,
  inclusions, requirements, packing, safety, documents and closing sections;
- server-derived pricing totals and cross-field date validation;
- tenant-scoped plan, immutable revision, transition, template, resource and
  private document metadata tables;
- staff API contracts for list, create, read, save, submit for review, approve
  and accepted-proposal conversion;
- optimistic version checks, approved/draft separation, append-only audit
  events and explicit role permissions; and
- hosted portal route allowlisting and restricted runtime database grants.

This slice does not yet provide portal screens, template/resource CRUD,
document upload, client sharing, recipient confirmation, PDF generation or
delivery. Those items must not be presented as complete.

## Data classification

| Data | Classification | Default client/offline treatment |
| --- | --- | --- |
| Destination editorial content | Internal until approved | Approved projection may be shared; shell may cache |
| Pricing and supplier details | Confidential | Approved recipient projection; no shared browser cache |
| Booking references | Confidential | Approved recipient projection; no offline cache by default |
| Passport, visa, medical or identity documents | Sensitive | Recipient grant plus verification; short-lived download only |
| Drafts and revision history | Internal | Staff only |
| Audit and access events | Internal security/operations | Authorised staff only |

## Planned slices

1. Foundation migration, domain repository and API contracts.
2. Portal lists, creation sources, autosave builder and revision restore.
3. Template/resource management and private document upload verification.
4. Approved client projection and responsive microsite.
5. Sharing, recipient verification, Resend delivery and access activity.
6. Bounded PDF generation and explicit offline delivery.
7. Staging security/accessibility UAT, handover and release preparation.

## Acceptance evidence

Foundation local evidence on 11 December 2026:

- API lint and typecheck: passed.
- Focused Travel Plan tests: 4/4 passed.
- Full TWE API regression suite: 285/285 passed.
- API/CMS production build: passed; existing portal gzip budgets remained
  within limits (`initialJs` 120403, `largestJs` 120403, `largestCss` 28044).
- Isolated PostgreSQL 17.11 migration/repository/restart/backup/restore drill:
  19/19 passed. It verified restricted runtime grants, tenant isolation,
  optimistic writes, immutable revisions, proposal conversion and exact logical
  restore without touching an existing database.

These are local implementation checks, not staging acceptance or deployment
approval. CI runs, staging artifacts and UAT decisions must be added as each
slice is promoted.

