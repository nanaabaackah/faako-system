import { buildCustomerInput } from "../../modules/customers/customerIdentity.js";
import { writeAuditLog } from "./auditLog.js";
import {
  createCustomer,
  findCustomerDuplicates,
} from "../../modules/customers/customerRepository.js";
import { isCustomerIdentityConflict } from "../../modules/customers/customerPolicy.js";

const CUSTOMER_SEGMENTS = new Set(["prospect", "active", "loyal", "risk"]);

const addBusinessDays = (date, days) => {
  const next = new Date(date);
  let remaining = Math.max(0, Number(days) || 0);
  while (remaining > 0) {
    next.setUTCDate(next.getUTCDate() + 1);
    const day = next.getUTCDay();
    if (day !== 0 && day !== 6) remaining -= 1;
  }
  next.setUTCHours(17, 0, 0, 0);
  return next;
};

export const getDefaultFollowUpDueAt = (now = new Date()) => addBusinessDays(now, 1).toISOString();

export const upsertCrmCustomerFromContact = async (
  client,
  organizationId,
  {
    name,
    email,
    phone,
    segmentOverride = "prospect",
  } = {},
  // Who created the record, for its audit entry. Kept apart from the details above,
  // which can come from a public request body.
  { source = "website", actorLabel = "Website enquiry", requestId = null, ipAddress = null } = {}
) => {
  const input = buildCustomerInput({ name, email, phone });
  if (input.errors.length) {
    const error = new Error("Valid customer identity details are required.");
    error.code = input.errors[0].code;
    throw error;
  }

  const duplicates = await findCustomerDuplicates(client, organizationId, input.value, { includeArchived: true });
  const existing = duplicates.find((candidate) => candidate.matchReason.startsWith("exact_"));
  // An archived customer stays archived (owner decision D1, 30 Dec 2026). A public
  // form must not reverse a staff decision, so the caller links its record to the
  // archived customer and flags it; reactivation is a staff action in Customers.
  if (existing) return existing;

  // A savepoint lets a simultaneous submission with the same email or phone,
  // refused by the unique indexes (CS-05), fall back to the record it created.
  await client.query("SAVEPOINT crm_customer_create");
  let customer;
  try {
    customer = await createCustomer(client, organizationId, input.value);
  } catch (error) {
    if (!isCustomerIdentityConflict(error)) throw error;
    await client.query("ROLLBACK TO SAVEPOINT crm_customer_create");
    const winners = await findCustomerDuplicates(client, organizationId, input.value, { includeArchived: true });
    const winner = winners.find((candidate) => candidate.matchReason.startsWith("exact_"));
    if (!winner) throw error;
    return winner;
  }
  await client.query("RELEASE SAVEPOINT crm_customer_create");
  // Same entry staff creates write (customers.js), with no user: the caller's
  // transaction keeps the record and its audit entry together (CS-03).
  await writeAuditLog(client, {
    userId: null,
    organizationId,
    action: "CUSTOMER_CREATED",
    targetType: "customer",
    targetId: String(customer.reference || customer.id),
    source,
    category: "customer",
    severity: "info",
    status: "ok",
    summary: `Created customer ${customer.reference || customer.id} from ${actorLabel.toLowerCase()}.`,
    actorType: "system",
    actorLabel,
    requestId,
    ipAddress,
    metadata: { customerType: customer.customerType || null },
  });
  const safeSegment = CUSTOMER_SEGMENTS.has(segmentOverride) ? segmentOverride : "prospect";
  const result = await client.query(
    `UPDATE "customer" SET "segmentOverride" = $1, "updatedAt" = NOW()
     WHERE id = $2 AND "organizationId" = $3
     RETURNING id, reference, "customerType", name, email, phone, "segmentOverride", "createdAt", "updatedAt"`,
    [safeSegment, customer.id, organizationId]
  );
  return result.rows[0] || customer;
};

export const createCrmContactRequest = async (
  client,
  organizationId,
  {
    name,
    email,
    phone,
    topic,
    eventDate,
    location,
    message,
    source = "contact_form",
    metadata = {},
  } = {},
  auditContext = {}
) => {
  const followUpDueAt = getDefaultFollowUpDueAt();

  await client.query("BEGIN");
  try {
    const customer = await upsertCrmCustomerFromContact(client, organizationId, {
      name,
      email,
      phone,
      segmentOverride: "prospect",
    }, auditContext);

    const requestRes = await client.query(
      `INSERT INTO "contactRequest" (
        "organizationId",
        "customerId",
        source,
        status,
        priority,
        name,
        email,
        phone,
        topic,
        "eventDate",
        location,
        message,
        "followUpDueAt",
        metadata,
        "createdAt",
        "updatedAt"
      ) VALUES ($1, $2, $3, 'new', 'normal', $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, NOW(), NOW())
      RETURNING id, "customerId", source, status, priority, topic, "eventDate", location, message, "followUpDueAt", "createdAt"`,
      [
        organizationId,
        customer.id,
        source,
        name,
        email,
        phone,
        topic || null,
        eventDate || null,
        location || null,
        message,
        followUpDueAt,
        JSON.stringify({ ...(metadata || {}), customerArchived: Boolean(customer.deletedAt) }),
      ]
    );
    const request = requestRes.rows[0];

    const activityRes = await client.query(
      `INSERT INTO "customerActivity" (
        "organizationId",
        "customerId",
        "contactRequestId",
        type,
        title,
        description,
        status,
        metadata,
        "createdAt",
        "updatedAt"
      ) VALUES ($1, $2, $3, 'contact_request', $4, $5, 'done', $6::jsonb, NOW(), NOW())
      RETURNING id, type, title, description, status, "createdAt"`,
      [
        organizationId,
        customer.id,
        request.id,
        topic ? `Planning brief: ${topic}` : "Planning brief received",
        message,
        JSON.stringify({
          source,
          eventDate: eventDate || null,
          location: location || null,
        }),
      ]
    );

    const taskRes = await client.query(
      `INSERT INTO "customerActivity" (
        "organizationId",
        "customerId",
        "contactRequestId",
        type,
        title,
        description,
        status,
        "dueAt",
        metadata,
        "createdAt",
        "updatedAt"
      ) VALUES ($1, $2, $3, 'follow_up_task', 'Follow up on planning brief', $4, 'open', $5, $6::jsonb, NOW(), NOW())
      RETURNING id, type, title, description, status, "dueAt", "createdAt"`,
      [
        organizationId,
        customer.id,
        request.id,
        topic ? `Reply with availability and options for ${topic}.` : "Reply with availability and options.",
        followUpDueAt,
        JSON.stringify({ source, requestStatus: "new" }),
      ]
    );

    await client.query("COMMIT");
    return {
      customer,
      request,
      activity: activityRes.rows[0],
      task: taskRes.rows[0],
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
};
