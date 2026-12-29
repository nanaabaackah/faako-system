// Owner decision (RB-28, 25 Dec 2026): the system administrator is a role, not an
// email address. Before this, any account whose email matched SYSTEM_ADMIN_EMAIL
// (default system_admin@reebs.com) skipped every permission check. Now only an
// account with the stored role "Superuser" does; migration
// 20261225120000_superuser_role gives that role to the existing account.
//
// A Superuser is an Owner with three extra powers: it can assign Owner, Admin,
// Manager and Water roles, change roles and per-user switches, and act across
// organisations. Everywhere else it is treated as an Owner, so the many checks
// that compare role names (["owner", "admin"] and so on) keep working. Nobody can
// give the Superuser role through the API; only a reviewed migration can.
//
// This file has no imports so that userAuth.js and accessControl.js can both use it.
export const SUPERUSER_ROLE = "superuser";

export const isSuperuserRole = (role) =>
  String(role || "").trim().toLowerCase() === SUPERUSER_ROLE;

export const isSuperuser = (user) =>
  user?.isSuperuser === true || isSuperuserRole(user?.role);

// The signed-in user as every handler sees it: role "Owner" plus isSuperuser.
// storedRole keeps the database value for display and audit.
export const presentSessionUser = (row) => {
  if (!row || typeof row !== "object") return row;
  if (!isSuperuserRole(row.role)) return { ...row, isSuperuser: false };
  return { ...row, storedRole: row.role, role: "Owner", isSuperuser: true };
};
