// Explicit application policy approved by the November 1 launch brief. The
// platform_admin identifier remains stable; it is displayed as Superadmin.
// This grants TWE application authority, never other tenants or infrastructure.
export const ROLE_PERMISSIONS = Object.freeze({
  platform_admin: Object.freeze(["retention.manage", "system.read", "security.read", "staff.stage", "staff.revoke", "staff.roles.manage", "audit.business.read", "maintenance.revoke_sessions", "support.request", "content.read", "content.write", "content.publish", "media.read", "media.write", "enquiries.read", "enquiries.write", "enquiries.correction.approve", "staff.manage", "templates.manage", "templates.draft", "plans.read", "plans.write", "plans.approve", "plans.deliver", "plans.templates.write", "plans.templates.manage", "plans.resources.write", "plans.resources.manage", "plans.documents.write", "plans.documents.manage", "plans.audit.read", "feedback.read", "feedback.write", "feedback.settings"]),
  owner: Object.freeze(["retention.manage", "content.read", "content.write", "content.publish", "media.read", "media.write", "enquiries.read", "enquiries.write", "enquiries.correction.approve", "staff.manage", "audit.business.read", "support.approve", "templates.manage", "templates.draft", "plans.read", "plans.write", "plans.approve", "plans.deliver", "plans.templates.write", "plans.templates.manage", "plans.resources.write", "plans.resources.manage", "plans.documents.write", "plans.documents.manage", "plans.audit.read", "feedback.read", "feedback.write", "feedback.settings"]),
  editor: Object.freeze(["content.read", "content.write", "media.read", "media.write", "enquiries.read", "enquiries.write", "enquiries.correction.submit", "templates.draft", "plans.read", "plans.write", "plans.review.submit", "plans.templates.write", "plans.resources.write", "feedback.read", "feedback.write"]),
});

/**
 * @typedef {keyof typeof ROLE_PERMISSIONS} StaffRole
 * @typedef {{ id?: string, organisationId?: string, role?: StaffRole }} PermissionActor
 * @typedef {{ created_at?: string, expires_at?: string, permission?: string, organisation_id?: string, user_id?: string, approved_by?: string, reason_reference?: string, revoked_at?: string | null }} SupportGrant
 */

/** @param {PermissionActor | null | undefined} actor @param {string} permission @param {string} organisationId */
export function hasPermission(actor, permission, organisationId) {
  const role = actor?.role;
  return Boolean(actor?.id && organisationId && actor.organisationId === organisationId &&
    role && Object.hasOwn(ROLE_PERMISSIONS, role) && ROLE_PERMISSIONS[role].includes(permission));
}

/** @param {SupportGrant | null | undefined} grant @param {PermissionActor} actor @param {string} permission @param {string} organisationId @param {number} [now] */
export function validSupportGrant(grant, actor, permission, organisationId, now = Date.now()) {
  // Initial support scope is read-only enquiries. No publishing, exports,
  // impersonation, role changes or arbitrary maintenance through elevation.
  const start = Date.parse(grant?.created_at || ""), end = Date.parse(grant?.expires_at || "");
  return Boolean(actor?.role === "platform_admin" && actor.organisationId === organisationId &&
    permission === "enquiries.read" && grant?.permission === permission &&
    grant.organisation_id === organisationId && grant.user_id === actor.id &&
    grant.approved_by && grant.approved_by !== actor.id && grant.reason_reference &&
    !grant.revoked_at && Number.isFinite(now) && start <= now && end > now &&
    end - start > 0 && end - start <= 30 * 60_000);
}
