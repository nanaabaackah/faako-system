import { z } from "zod";
import { ContentError } from "../content/schema.js";
import { hasPermission } from "./permissions.js";

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    (v) =>
      !Number.isNaN(Date.parse(v)) &&
      new Date(v).toISOString().slice(0, 10) === v,
  );
const cursorSchema = z
  .object({ time: z.string().datetime(), tie: z.string().regex(/^[a-f0-9]{32}$/) })
  .strict();
export const activityQuery = z
  .object({
    category: z
      .enum([
        "all",
        "content",
        "media",
        "publication",
        "staff",
        "email_template",
        "auth",
        "support",
        "system",
      ])
      .default("all"),
    from: day.optional(),
    to: day.optional(),
    cursor: z.string().max(500).optional(),
  })
  .strict();
export function decodeActivityCursor(value) {
  if (!value) return null;
  try {
    return cursorSchema.parse(
      JSON.parse(Buffer.from(value, "base64url").toString("utf8")),
    );
  } catch {
    throw new ContentError(
      400,
      "validation_error",
      "Refresh the activity list; its page reference is invalid.",
    );
  }
}
export async function readActivity(service, actor, input, security = false) {
  const query = activityQuery.parse(input);
  const permission = security ? "security.read" : "audit.business.read";
  const current = await service.actor(service.pool, actor, permission);
  if (!hasPermission(current, permission, service.organisationId))
    throw new ContentError(403, "permission_error", "Activity access denied.");
  const categories = security
    ? ["auth", "staff", "support", "system"]
    : ["content", "media", "publication", "staff", "email_template"];
  if (query.category !== "all" && !categories.includes(query.category))
    throw new ContentError(
      400,
      "validation_error",
      "Choose an available activity category.",
    );
  if (query.from && query.to && query.from > query.to)
    throw new ContentError(
      400,
      "validation_error",
      "The end date must follow the start date.",
    );
  const cursor = decodeActivityCursor(query.cursor);
  const values = [service.organisationId];
  const bind = (v) => {
    values.push(v);
    return "$" + values.length;
  };
  const clauses = [
    "a.organisation_id=$1",
    `split_part(a.action,'.',1)=ANY(${bind(query.category === "all" ? categories : [query.category])}::text[])`,
  ];
  if (!security) clauses.push("a.action NOT LIKE 'staff.bootstrap.%'");
  if (query.from) clauses.push(`a.created_at>=${bind(query.from)}::date`);
  if (query.to)
    clauses.push(`a.created_at<${bind(query.to)}::date+interval '1 day'`);
  if (cursor) {
    const time = bind(cursor.time);
    const tie = bind(cursor.tie);
    clauses.push(`(a.created_at,md5(a.id::text))<(${time}::timestamptz,${tie})`);
  }
  const { rows } = await service.pool.query(
    `SELECT a.id,a.action,a.actor_id,a.record_id,a.request_id,a.created_at,
    to_char(a.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time,
    md5(a.id::text) AS cursor_tie,
    r.user_id,r.previous_role,r.next_role,r.approval_reference,
    ap.preferred_name AS actor_preferred_name,ap.first_name AS actor_first_name,ap.last_name AS actor_last_name,
    tp.preferred_name AS target_preferred_name,tp.first_name AS target_first_name,tp.last_name AS target_last_name
    FROM twe.audit_records a LEFT JOIN twe.staff_role_changes r ON r.organisation_id=a.organisation_id AND r.id=a.record_id AND a.action='staff.role_changed'
    LEFT JOIN twe.staff_profiles ap ON ap.organisation_id=a.organisation_id AND ap.user_id=a.actor_id
    LEFT JOIN twe.staff_profiles tp ON tp.organisation_id=a.organisation_id AND tp.user_id=r.user_id
    WHERE ${clauses.join(" AND ")} ORDER BY a.created_at DESC,md5(a.id::text) DESC LIMIT 51`,
    values,
  );
  const page = rows.slice(0, 50),
    last = page.at(-1);
  const technical=actor.role === "platform_admin";
  const name=(preferred,first,last,fallback)=>preferred || [first,last].filter(Boolean).join(" ") || fallback;
  return {
    items: page.map(row => ({
      action: row.action, created_at: row.created_at,
      actorName: name(row.actor_preferred_name,row.actor_first_name,row.actor_last_name,row.actor_id ? "Staff member" : "System"),
      affectedName: row.user_id ? name(row.target_preferred_name,row.target_first_name,row.target_last_name,"Staff account") : null,
      previous_role: row.previous_role, next_role: row.next_role, approval_reference: row.approval_reference,
      reference: `ACT-${new Date(row.created_at).toISOString().slice(0,10).replaceAll("-","")}-${String(row.id).slice(0,6).toUpperCase()}`,
      ...(technical ? { technicalDetails: { auditId:row.id,actorId:row.actor_id,recordId:row.record_id,requestId:row.request_id,userId:row.user_id } } : {}),
    })),
    nextCursor:
      rows.length > 50
        ? Buffer.from(
            JSON.stringify({ time: last.cursor_time, tie: last.cursor_tie }),
          ).toString("base64url")
        : null,
  };
}
