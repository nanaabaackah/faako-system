-- RB-28 (owner decision, 25 Dec 2026): the system administrator is a role, not an
-- email address. Before this release, any account signed in as
-- system_admin@reebs.com skipped every permission check. From this release only
-- the stored role "Superuser" does, so this gives that role to that account.
--
-- Data only: no table or column changes. It changes at most one row per
-- organisation, and nothing when the account does not exist or is already a
-- Superuser, so it is safe to run again.
--
-- The previous role is kept in the audit log (metadata.previousRole) so the change
-- can be reversed exactly. Rollback (docs/apps/reebs/v1-module-policy.md, "Superuser
-- role"):
--   UPDATE "user" u
--      SET role = a.metadata->>'previousRole', "updatedAt" = NOW()
--     FROM "auditLog" a
--    WHERE a.action = 'USER_ACCESS_UPDATED'
--      AND a.metadata->>'migration' = '20261225120000_superuser_role'
--      AND a."targetType" = 'user'
--      AND a."targetId" = u.id::text
--      AND LOWER(BTRIM(u.role)) = 'superuser';
-- Roll the code back first: older code does not know the Superuser role.

WITH target AS (
  SELECT u.id, u."organizationId", u.role AS previous_role
  FROM "user" u
  WHERE LOWER(BTRIM(u.email)) = 'system_admin@reebs.com'
    AND LOWER(BTRIM(COALESCE(u.role, ''))) <> 'superuser'
  FOR UPDATE
),
promoted AS (
  UPDATE "user" u
     SET role = 'Superuser',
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
    'newRole', 'Superuser',
    'reason', 'RB-28: the system administrator becomes the Superuser role',
    'migration', '20261225120000_superuser_role'
  ),
  'migration',
  'access',
  'warning',
  'ok',
  'Gave the system administrator account the Superuser role.',
  'system',
  'Database migration',
  NOW()
FROM target t
JOIN promoted p ON p.id = t.id;
