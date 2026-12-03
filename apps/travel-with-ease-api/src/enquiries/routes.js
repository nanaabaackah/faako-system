import { createHash, randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { createErrorResponse, createSuccessResponse } from "@faako/api-contracts";
import { transaction } from "../db/database.js";

const uuid = z.string().uuid();
const statuses = z.enum(["new", "contacted", "closed"]);
const kinds = z.enum(["personalised", "package", "legacy_estimator"]);
const update = z.object({
  status: statuses,
  expectedVersion: z.number().int().min(0).max(4294967295),
}).strict();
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
  };
}

function detailedRecord(row) {
  const details = { ...(row.details || {}) };
  delete details.manualFingerprint;
  delete details.recordedBy;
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
        offset: z.coerce.number().int().min(0).max(10000).default(0),
      }).strict();
      const filters = schema.safeParse(req.query);
      if (!filters.success) return error(req, res, 400, "validation_error", "Check the enquiry filters.");
      const { status, kind, category, service, package: packageFilter, search, offset } = filters.data;
      const values = [organisationId];
      const conditions = ["organisation_id = $1"];
      if (status) { values.push(status); conditions.push(`status = $${values.length}`); }
      if (kind) { values.push(kind); conditions.push(`kind = $${values.length}`); }
      if (category) { values.push(category); conditions.push(`details->>'entryType' = $${values.length}`); }
      if (service) { values.push(service); conditions.push(`details->>'selectedServiceId' = $${values.length}`); }
      if (packageFilter) { values.push(`%${packageFilter}%`); conditions.push(`(details->>'selectedPackageId' ILIKE $${values.length} OR details->>'selectedPackageTitle' ILIKE $${values.length})`); }
      if (search) { values.push(`%${search}%`); conditions.push(`(contact->>'name' ILIKE $${values.length} OR id::text ILIKE $${values.length})`); }
      values.push(offset);
      const result = await pool.query(
        `SELECT id, kind, status, created_at,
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
        "SELECT status, count(*)::int AS count FROM twe.enquiries WHERE organisation_id=$1 GROUP BY status",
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
           RETURNING id,kind,status,contact,details,created_at,updated_at,xmin::text AS version`,
          [input.idempotencyKey, organisationId, contact, details]);
        if (inserted.rowCount) {
          await client.query(
            `INSERT INTO twe.audit_records (id,organisation_id,actor_id,action,record_id,request_id)
             VALUES ($1,$2,$3,'enquiries.manual_created',$4,$5)`,
            [randomUUID(), organisationId, req.staff.id, input.idempotencyKey, req.requestId]);
          return { row: inserted.rows[0], replayed: false };
        }
        const existing = await client.query(
          "SELECT id,kind,status,contact,details,created_at,updated_at,xmin::text AS version FROM twe.enquiries WHERE organisation_id=$1 AND id=$2 FOR SHARE",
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
        "SELECT id, kind, status, contact, details, created_at, updated_at, xmin::text AS version FROM twe.enquiries WHERE organisation_id = $1 AND id = $2",
        [organisationId, id.data]);
      if (!result.rows.length) return error(req, res, 404, "not_found", "Enquiry not found.");
      return send(req, res, detailedRecord(result.rows[0]));
    } catch (cause) { return next(cause); }
  });

  router.post("/:id/status", auth.requireMutation, auth.requirePermission("enquiries.write"), async (req, res, next) => {
    const id = uuid.safeParse(req.params.id);
    const payload = update.safeParse(req.body);
    if (!id.success || !payload.success) return error(req, res, 400, "validation_error", "Check the enquiry status and revision.");
    try {
      const record = await transaction(pool, async client => {
        const changed = await client.query(
          `UPDATE twe.enquiries SET status = $3, updated_at = now()
           WHERE organisation_id = $1 AND id = $2 AND xmin::text = $4
           RETURNING id, kind, status, contact, details, created_at, updated_at, xmin::text AS version`,
          [organisationId, id.data, payload.data.status, String(payload.data.expectedVersion)]);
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
