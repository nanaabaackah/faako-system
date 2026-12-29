-- Owner decision (25 Dec 2026): REEBS v1.0.0 has four roles: Owner, Admin, Staff and
-- Water (plus the Superuser account). The Manager, Warehouse and Driver roles are
-- removed, and the owner chose to move every account holding one of them to Staff.
-- The old "Sales" label is moved to Staff too (owner, 25 Dec 2026). Permissions
-- already treated Sales as Staff, but Stock only accepts the label "Staff", so a
-- Sales account could not send stock edits for approval. After this it can.
-- The old "Viewer" and "Custodian" labels move to Staff for the same reason (owner,
-- 27 Dec 2026). Production had no account with either on 24 Dec.
--
-- Data only: no table or column changes. Each moved account gets an audit entry
-- with its previous role. Invitations not yet accepted or revoked are moved too,
-- so accepting one cannot bring a removed role back. Nothing changes when no row
-- holds a removed role, so it is safe to run again.
--
-- Staff can view stock and send edit requests for approval, so a former Driver
-- or Sales account gains that access (the owner accepted this). A former Manager
-- or Warehouse account loses access, including cost prices; an owner can give the
-- cost switch back per user in Users & Permissions.
--
-- Rollback (docs/security/authorisation-current-state.md, "Roles in v1"):
--   UPDATE "user" u
--      SET role = a.metadata->>'previousRole', "updatedAt" = NOW()
--     FROM "auditLog" a
--    WHERE a.action = 'USER_ACCESS_UPDATED'
--      AND a.metadata->>'migration' = '20261225130000_remove_v1_roles'
--      AND a."targetType" = 'user'
--      AND a."targetId" = u.id::text
--      AND LOWER(BTRIM(u.role)) = 'staff';
-- Moved invitations have no audit entry and stay Staff. Roll the code back first:
-- this release refuses the removed roles, and older code still offers them.

WITH target AS (
  SELECT u.id, u."organizationId", u.role AS previous_role
  FROM "user" u
  WHERE LOWER(BTRIM(COALESCE(u.role, ''))) IN ('manager', 'warehouse', 'driver', 'sales', 'viewer', 'custodian')
  FOR UPDATE
),
moved AS (
  UPDATE "user" u
     SET role = 'Staff',
         "updatedAt" = NOW()
    FROM target t
   WHERE u.id = t.id
  RETURNING u.id
)
INSERT INTO "auditLog" (
  "organizationId", "userId", action, "targetType", "targetId", metadata,
  source, category, severity, status, summary, "actorType", "actorLabel", "createdAt"
)
SELECT
  t."organizationId",
  NULL,
  'USER_ACCESS_UPDATED',
  'user',
  t.id::text,
  jsonb_build_object(
    'previousRole', t.previous_role,
    'newRole', 'Staff',
    'reason', 'REEBS v1.0.0 removes the Manager, Warehouse and Driver roles and the Sales, Viewer and Custodian labels (owner decisions, 25 and 27 Dec 2026)',
    'migration', '20261225130000_remove_v1_roles'
  ),
  'migration',
  'access',
  'warning',
  'ok',
  'Moved the account from ' || t.previous_role || ' to Staff: v1.0.0 has Owner, Admin, Staff and Water roles.',
  'system',
  'Database migration',
  NOW()
FROM target t
JOIN moved m ON m.id = t.id;

UPDATE "userInvitation"
   SET role = 'Staff'
 WHERE LOWER(BTRIM(COALESCE(role, ''))) IN ('manager', 'warehouse', 'driver', 'sales', 'viewer', 'custodian')
   AND "acceptedAt" IS NULL
   AND "revokedAt" IS NULL;
