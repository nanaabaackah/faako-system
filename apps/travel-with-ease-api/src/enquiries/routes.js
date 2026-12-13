import { createHash, randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { createErrorResponse, createSuccessResponse } from "@faako/api-contracts";
import { transaction } from "../db/database.js";

const uuid = z.string().uuid();
const statuses = z.enum(["new", "contacted", "closed"]);
const kinds = z.enum(["personalised", "package", "legacy_estimator"]);
const expectedVersion = z.number().int().min(0).max(2147483647);
const update = z.object({
  status: statuses,
  expectedVersion,
}).strict();
const archiveUpdate = z.object({ archived: z.boolean(), expectedVersion }).strict();
const enquiryEdit = z.object({
  expectedVersion,
  reason: z.string().trim().min(1).max(1000),
  name: z.string().trim().min(1).max(120).optional(),
  email: z.string().trim().email().max(254).optional().or(z.literal("")),
  phone: z.string().trim().max(40).optional(),
  summary: z.string().trim().min(1).max(4000).optional(),
}).strict().refine(value => ["name", "email", "phone", "summary"].some(field => Object.hasOwn(value, field)), {
  message: "Provide at least one enquiry change.",
});
const manualEnquiry = z.object({
  idempotencyKey: uuid,
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(254).optional().or(z.literal("")),
  phone: z.string().trim().max(40).optional().or(z.literal("")),
  channel: z.enum(["whatsapp", "telephone", "email", "walk_in", "other"]),
  summary: z.string().trim().min(1).max(4000),
}).strict().refine(value => Boolean(value.email || value.phone), {
  message: "Provide an email address or phone number.",
});

function listRecord(row) {
  return {
    id: row.id, kind: row.kind, status: row.status,
    demo: row.source === "staging_demo",
    contact: { name: row.contact_name || "" },
    created_at: row.created_at,
    category: row.entry_type || (row.kind === "package" ? "package" : "general"),
    service: row.service_title || null,
    serviceId: row.service_id || null,
    package: row.package_title || null,
    packageId: row.package_id || null,
    archived: Boolean(row.archived_at),
    archived_at: row.archived_at || null,
  };
}

function safeDetails(input) {
  const details = { ...(input || {}) };
  delete details.manualFingerprint;
  delete details.recordedBy;
  return details;
}

function detailedRecord(row) {
  const details = safeDetails(row.details);
  return {
    id: row.id, kind: row.kind, status: row.status,
    demo: row.source === "staging_demo" || details.source === "staging_demo",
    contact: row.contact, created_at: row.created_at,
    category: details.entryType || (row.kind === "package" ? "package" : "general"),
    service: details.selectedServiceTitle || null,
    serviceId: details.selectedServiceId || null,
    package: details.selectedPackageTitle || null,
    packageId: details.selectedPackageId || null,
    ...(row.version !== undefined ? { version: Number(row.version) } : {}),
    archived: Boolean(row.archived_at),
    archived_at: row.archived_at || null,
    details,
    updated_at: row.updated_at,
  };
}

// No generated data or artificial enquiry counts. All reads are tenant-scoped.
export function enquiriesRoutes({ pool, organisationId, auth }) {
  if (!pool || !organisationId || !auth) throw new Error("Enquiry inbox requires database and staff authentication.");
  const router = Router();
  const send = (req, res, data, status = 200) =>
    res.status(status).json(createSuccessResponse(data, { requestId: req.requestId }));
  const error = (req, res, status, code, message) =>
    res.status(status).json(createErrorResponse({ code, message }, { requestId: req.requestId }));
  router.use(auth.requirePermission("enquiries.read"));

  router.get("/", async (req, res, next) => {
    try {
      const schema = z.object({
        status: statuses.optional(),
        kind: kinds.optional(),
        category: z.enum(["general", "service", "package", "direct"]).optional(),
        service: z.string().trim().max(80).optional(),
        package: z.string().trim().max(160).optional(),
        search: z.string().trim().max(120).optional(),
        archived: z.enum(["exclude", "include", "only"]).default("exclude"),
        offset: z.coerce.number().int().min(0).max(10000).default(0),
      }).strict();
      const filters = schema.safeParse(req.query);
      if (!filters.success) return error(req, res, 400, "validation_error", "Check the enquiry filters.");
      const { status, kind, category, service, package: packageFilter, search, archived, offset } = filters.data;
      const values = [organisationId];
      const conditions = ["organisation_id = $1"];
      if (archived === "exclude") conditions.push("archived_at IS NULL");
      else if (archived === "only") conditions.push("archived_at IS NOT NULL");
      if (status) { values.push(status); conditions.push(`status = $${values.length}`); }
      if (kind) { values.push(kind); conditions.push(`kind = $${values.length}`); }
      if (category) { values.push(category); conditions.push(`details->>'entryType' = $${values.length}`); }
      if (service) { values.push(service); conditions.push(`details->>'selectedServiceId' = $${values.length}`); }
      if (packageFilter) { values.push(`%${packageFilter}%`); conditions.push(`(details->>'selectedPackageId' ILIKE $${values.length} OR details->>'selectedPackageTitle' ILIKE $${values.length})`); }
      if (search) { values.push(`%${search}%`); conditions.push(`(contact->>'name' ILIKE $${values.length} OR id::text ILIKE $${values.length})`); }
      values.push(offset);
      const result = await pool.query(
        `SELECT id, kind, status, created_at, archived_at,
                contact->>'name' AS contact_name,
                details->>'source' AS source,
                details->>'entryType' AS entry_type,
                details->>'selectedServiceTitle' AS service_title,
                details->>'selectedServiceId' AS service_id,
                details->>'selectedPackageTitle' AS package_title,
                details->>'selectedPackageId' AS package_id
          FROM twe.enquiries WHERE ${conditions.join(" AND ")}
          ORDER BY created_at DESC, id DESC LIMIT 26 OFFSET $${values.length}`, values);
      const hasMore = result.rows.length > 25;
      return send(req, res, {
        items: result.rows.slice(0, 25).map(listRecord),
        nextOffset: hasMore ? offset + 25 : null,
      });
    } catch (cause) { return next(cause); }
  });

  router.get("/summary", async (req, res, next) => {
    try {
      const { rows } = await pool.query(
        "SELECT status, count(*)::int AS count FROM twe.enquiries WHERE organisation_id=$1 AND archived_at IS NULL GROUP BY status",
        [organisationId],
      );
      const counts = { new: 0, contacted: 0, closed: 0 };
      for (const row of rows) if (Object.hasOwn(counts, row.status)) counts[row.status] = Number(row.count);
      return send(req, res, { counts });
    } catch (cause) { return next(cause); }
  });

  router.post("/", auth.requireMutation, auth.requirePermission("enquiries.write"), async (req, res, next) => {
    const payload = manualEnquiry.safeParse(req.body);
    if (!payload.success) return error(req, res, 400, "validation_error", "Check the traveller, contact method, channel and enquiry summary.");
    const input = payload.data;
    const contact = {
      name: input.name,
      ...(input.email ? { email: input.email.toLowerCase() } : {}),
      ...(input.phone ? { phone: input.phone } : {}),
    };
    const fingerprint = createHash("sha256").update(JSON.stringify({ ...input, email: input.email?.toLowerCase() || "" })).digest("hex");
    const details = {
      entryType: "direct",
      source: `manual_${input.channel}`,
      sourcePath: `Staff entry · ${input.channel.replaceAll("_", " ")}`,
      summary: input.summary,
      manualFingerprint: fingerprint,
      recordedBy: req.staff.id,
    };
    try {
      const result = await transaction(pool, async client => {
        const inserted = await client.query(
          `INSERT INTO twe.enquiries (id,organisation_id,kind,status,contact,details,notice_at)
           VALUES ($1,$2,'personalised','new',$3,$4,now()) ON CONFLICT (organisation_id,id) DO NOTHING
           RETURNING id,kind,status,contact,details,created_at,updated_at,archived_at,version`,
          [input.idempotencyKey, organisationId, contact, details]);
        if (inserted.rowCount) {
          await client.query(
            `INSERT INTO twe.audit_records (id,organisation_id,actor_id,action,record_id,request_id)
             VALUES ($1,$2,$3,'enquiries.manual_created',$4,$5)`,
            [randomUUID(), organisationId, req.staff.id, input.idempotencyKey, req.requestId]);
          return { row: inserted.rows[0], replayed: false };
        }
        const existing = await client.query(
          "SELECT id,kind,status,contact,details,created_at,updated_at,archived_at,version FROM twe.enquiries WHERE organisation_id=$1 AND id=$2 FOR SHARE",
          [organisationId, input.idempotencyKey]);
        if (existing.rows[0]?.details?.manualFingerprint !== fingerprint) return null;
        return { row: existing.rows[0], replayed: true };
      });
      if (!result) return error(req, res, 409, "conflict", "This enquiry reference was already used for different details. Start a new entry.");
      return send(req, res, { ...detailedRecord(result.row), replayed: result.replayed }, result.replayed ? 200 : 201);
    } catch (cause) { return next(cause); }
  });

  router.get("/:id", async (req, res, next) => {
    const id = uuid.safeParse(req.params.id);
    if (!id.success) return error(req, res, 400, "validation_error", "Invalid enquiry reference.");
    try {
      const result = await pool.query(
        "SELECT id, kind, status, contact, details, created_at, updated_at, archived_at, version FROM twe.enquiries WHERE organisation_id = $1 AND id = $2",
        [organisationId, id.data]);
      if (!result.rows.length) return error(req, res, 404, "not_found", "Enquiry not found.");
      return send(req, res, detailedRecord(result.rows[0]));
    } catch (cause) { return next(cause); }
  });

  router.get("/:id/revisions", async (req, res, next) => {
    const id = uuid.safeParse(req.params.id);
    if (!id.success) return error(req, res, 400, "validation_error", "Invalid enquiry reference.");
    try {
      const exists = await pool.query(
        "SELECT 1 FROM twe.enquiries WHERE organisation_id=$1 AND id=$2",
        [organisationId, id.data],
      );
      if (!exists.rows.length) return error(req, res, 404, "not_found", "Enquiry not found.");
      const result = await pool.query(
        `SELECT version, contact, details, change_kind, reason, created_at
         FROM twe.enquiry_revisions
         WHERE organisation_id=$1 AND enquiry_id=$2
         ORDER BY version DESC LIMIT 50`,
        [organisationId, id.data],
      );
      return send(req, res, { items: result.rows.map(row => ({
        version: Number(row.version),
        contact: row.contact,
        details: safeDetails(row.details),
        changeKind: row.change_kind,
        reason: row.reason,
        created_at: row.created_at,
      })) });
    } catch (cause) { return next(cause); }
  });

  router.patch("/:id", auth.requireMutation, auth.requirePermission("enquiries.write"), async (req, res, next) => {
    const id = uuid.safeParse(req.params.id);
    const payload = enquiryEdit.safeParse(req.body);
    if (!id.success || !payload.success) return error(req, res, 400, "validation_error", "Check the enquiry changes, reason and revision.");
    try {
      const record = await transaction(pool, async client => {
        const current = await client.query(
          `SELECT id,kind,status,contact,details,created_at,updated_at,archived_at,version
           FROM twe.enquiries WHERE organisation_id=$1 AND id=$2 AND version=$3 FOR UPDATE`,
          [organisationId, id.data, payload.data.expectedVersion],
        );
        if (!current.rows.length) return null;
        const row = current.rows[0];
        const contact = { ...row.contact };
        const details = { ...row.details };
        if (payload.data.name !== undefined) contact.name = payload.data.name;
        if (payload.data.email !== undefined) {
          if (payload.data.email) contact.email = payload.data.email.toLowerCase();
          else delete contact.email;
        }
        if (payload.data.phone !== undefined) {
          if (payload.data.phone) contact.phone = payload.data.phone;
          else delete contact.phone;
        }
        if (!contact.email && !contact.phone) return { invalidContact: true };
        if (payload.data.summary !== undefined) details.summary = payload.data.summary;
        await client.query(
          `INSERT INTO twe.enquiry_revisions
             (id,organisation_id,enquiry_id,version,contact,details,change_kind,request_id)
           VALUES ($1,$2,$3,0,$4,$5,'original',$6)
           ON CONFLICT (organisation_id,enquiry_id,version) DO NOTHING`,
          [randomUUID(), organisationId, id.data, row.contact, row.details, `${req.requestId}:original`],
        );
        const nextVersion = Number(row.version) + 1;
        await client.query(
          `INSERT INTO twe.enquiry_revisions
             (id,organisation_id,enquiry_id,version,contact,details,change_kind,reason,actor_id,request_id)
           VALUES ($1,$2,$3,$4,$5,$6,'staff_correction',$7,$8,$9)`,
          [randomUUID(), organisationId, id.data, nextVersion, contact, details, payload.data.reason, req.staff.id, req.requestId],
        );
        const changed = await client.query(
          `UPDATE twe.enquiries SET contact=$4,details=$5,version=$3,updated_at=now()
           WHERE organisation_id=$1 AND id=$2 AND version=$6
           RETURNING id,kind,status,contact,details,created_at,updated_at,archived_at,version`,
          [organisationId, id.data, nextVersion, contact, details, payload.data.expectedVersion],
        );
        await client.query(
          `INSERT INTO twe.audit_records (id,organisation_id,actor_id,action,record_id,request_id)
           VALUES ($1,$2,$3,'enquiries.corrected',$4,$5)`,
          [randomUUID(), organisationId, req.staff.id, id.data, req.requestId],
        );
        return changed.rows[0];
      });
      if (record?.invalidContact) return error(req, res, 400, "validation_error", "Keep at least one email address or phone number.");
      if (!record) return error(req, res, 409, "conflict", "Enquiry changed or is unavailable. Refresh before retrying.");
      return send(req, res, detailedRecord(record));
    } catch (cause) { return next(cause); }
  });

  router.post("/:id/archive", auth.requireMutation, auth.requirePermission("enquiries.write"), async (req, res, next) => {
    const id = uuid.safeParse(req.params.id);
    const payload = archiveUpdate.safeParse(req.body);
    if (!id.success || !payload.success) return error(req, res, 400, "validation_error", "Check the archive action and revision.");
    try {
      const record = await transaction(pool, async client => {
        const changed = await client.query(
          `UPDATE twe.enquiries
           SET archived_at=CASE WHEN $3 THEN COALESCE(archived_at,now()) ELSE NULL END,
               version=version+1,updated_at=now()
           WHERE organisation_id=$1 AND id=$2 AND version=$4
             AND (($3 AND archived_at IS NULL) OR (NOT $3 AND archived_at IS NOT NULL))
           RETURNING id,kind,status,contact,details,created_at,updated_at,archived_at,version`,
          [organisationId, id.data, payload.data.archived, payload.data.expectedVersion],
        );
        if (!changed.rows.length) return null;
        await client.query(
          `INSERT INTO twe.audit_records (id,organisation_id,actor_id,action,record_id,request_id)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [randomUUID(), organisationId, req.staff.id, payload.data.archived ? "enquiries.archived" : "enquiries.restored", id.data, req.requestId],
        );
        return changed.rows[0];
      });
      if (!record) return error(req, res, 409, "conflict", "Enquiry changed or the archive action is no longer available. Refresh before retrying.");
      return send(req, res, detailedRecord(record));
    } catch (cause) { return next(cause); }
  });

  router.post("/:id/status", auth.requireMutation, auth.requirePermission("enquiries.write"), async (req, res, next) => {
    const id = uuid.safeParse(req.params.id);
    const payload = update.safeParse(req.body);
    if (!id.success || !payload.success) return error(req, res, 400, "validation_error", "Check the enquiry status and revision.");
    try {
      const record = await transaction(pool, async client => {
        const changed = await client.query(
          `UPDATE twe.enquiries SET status = $3, version=version+1, updated_at = now()
           WHERE organisation_id = $1 AND id = $2 AND version = $4
           RETURNING id, kind, status, contact, details, created_at, updated_at, archived_at, version`,
          [organisationId, id.data, payload.data.status, payload.data.expectedVersion]);
        if (!changed.rows.length) return null;
        await client.query(
          `INSERT INTO twe.audit_records (id, organisation_id, actor_id, action, record_id, request_id)
           VALUES ($1, $2, $3, 'enquiries.status_changed', $4, $5)`,
          [randomUUID(), organisationId, req.staff.id, id.data, req.requestId]);
        return changed.rows[0];
      });
      if (!record) return error(req, res, 409, "conflict", "Enquiry changed or is unavailable. Refresh before retrying.");
      return send(req, res, detailedRecord(record));
    } catch (cause) { return next(cause); }
  });
  return router;
}
