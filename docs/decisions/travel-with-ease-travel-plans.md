# ADR: Travel With Ease Travel Plans domain

Date: 2026-12-11  
Status: Accepted for v1.1.0 implementation

## Context

Travel With Ease needs client proposals and confirmed travel packs without a
second builder, duplicated itinerary data or public-site deployments. Records
may include pricing, booking references and sensitive travel documents. The
existing TWE boundary is an Astro public site, React/Vite staff portal,
Express API, PostgreSQL, Cloudflare and private R2-compatible storage.

## Decision

- Use one app-owned `TravelPlan` aggregate with `proposal` and `pack` stages.
- Preserve accepted proposal content as an immutable revision when converting
  the same aggregate into a pack.
- Store searchable lifecycle metadata relationally and validated presentation
  content in immutable JSONB revisions.
- Keep draft and approved revision pointers separate. Editing an approved or
  delivered plan creates a new draft without changing the approved client view.
- Keep Travel Plan tables, routes and jobs separate from CMS content and
  publication jobs. Travel Plan writes never trigger a website build.
- Use integer minor units and ISO currency codes. The API derives option totals
  and validates trip, flight, accommodation and itinerary dates.
- Use existing staff sessions and add explicit `plans.*` permissions. Owner and
  Superadmin may approve/deliver; Editor may create and edit but not approve,
  deliver or administer sensitive documents.
- Store document objects in a separate private namespace. Metadata records are
  tenant-scoped, classified and unavailable until a later upload-verification
  workflow marks them available.
- In the sharing slice, use stable public references plus hashed capability
  secrets, recipient verification for confirmation/sensitive documents, and
  short-lived private object access.
- Cache only the generic client shell by default. Plan data and documents use
  private/no-store responses; offline delivery begins with an explicit PDF.

## Consequences

One domain and renderer can support proposals, packs, PDFs and future group-trip
features without parallel models. Immutable revisions increase storage use but
make approvals and audit evidence reliable. The generic client shell can be
deployed once while plan creation and delivery remain data-only operations.

Client sharing, R2 upload, malware verification, PDF processing and recipient
activity are separate reviewed slices; the foundation schema does not make
those unfinished capabilities available.

## Migration and rollback

Migration `025_travel_plan_foundation.sql` is additive and must be deployed
before code that mounts Travel Plan repositories. Before any plan data exists,
the new tables, triggers and indexes can be dropped in reverse dependency order.
After data exists, rollback means reverting application routing while preserving
the tables and immutable history; production records must not be dropped as a
routine rollback.

