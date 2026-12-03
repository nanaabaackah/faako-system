import { randomUUID } from "node:crypto";
import { transaction } from "../db/database.js";
import { appendAudit } from "../audit.js";
import { ContentError } from "../content/schema.js";
import { hasPermission, validSupportGrant } from "./permissions.js";
import { lockStaff, protectLastOwner, invalidateStaffAccess, recordRoleChange } from './staff-policy.js';
import { developerHandoverStatus, handoverDeveloper, requestDeveloperHandover } from "./handover.js";
import { staffReference } from "./profile.js";

const denied = () => { throw new ContentError(403, "permission_error", "Administrative permission denied."); };

export class Administration {
  constructor(pool, organisationId, settings, environment) {
    this.pool = pool; this.organisationId = organisationId; this.settings = settings; this.environment = environment;
  }
  async actor(client, actor, permission) {
    if (actor.organisationId !== this.organisationId) denied();
    const { rows } = await client.query("SELECT id, role FROM twe.staff_users WHERE organisation_id=$1 AND id=$2 AND active=true FOR SHARE", [this.organisationId, actor.id]);
    const current = rows[0] && { ...rows[0], organisationId: this.organisationId };
    if (!hasPermission(current, permission, this.organisationId)) denied();
    return current;
  }
  audit(client, actor, action, recordId, requestId) {
    return appendAudit(client, { organisationId: this.organisationId, actorId: actor.id, action, recordId, requestId });
  }
  async resolveStaffReference(actor, reference) {
    const current = await this.actor(this.pool,actor,actor.role === "platform_admin" ? "staff.stage" : "staff.manage");
    if (current.role === "platform_admin" && /^[a-f0-9-]{36}$/i.test(reference)) return reference;
    if (!/^STAFF-[A-F0-9]{12}$/.test(reference)) denied();
    const {rows}=await this.pool.query("SELECT user_id FROM twe.staff_profiles WHERE organisation_id=$1 AND staff_reference=$2",[this.organisationId,reference]);
    if (!rows[0]) denied();
    return rows[0].user_id;
  }
  async resolveHandoverReference(actor, reference) {
    if (!/^HND-[A-F0-9]{12}$/.test(reference)) denied();
    const {rows}=await this.pool.query(`SELECT id FROM twe.staff_handover_requests
      WHERE organisation_id=$1 AND (developer_id=$2 OR client_id=$2)
      AND 'HND-' || upper(substr(replace(id::text,'-',''),1,12))=$3`,
    [this.organisationId,actor.id,reference]);
    if (rows.length !== 1) denied();
    return rows[0].id;
  }
  handoverStatus(actor) {
    return developerHandoverStatus(this.pool, {
      environment: this.environment,
      organisationId: this.organisationId,
      actor,
    });
  }
  requestHandover(actor, staffSession, identity, input, requestId) {
    return requestDeveloperHandover(this.pool, {
      environment: this.environment,
      organisationId: this.organisationId,
      settings: this.settings,
      developer: actor,
      developerSessionHash: staffSession?.hash,
      developerIdentity: identity,
      clientId: input.clientId,
      approvalReference: input.approvalReference,
      requestId,
    });
  }
  approveHandover(actor, staffSession, identity, handoverId, requestId) {
    return handoverDeveloper(this.pool, {
      environment: this.environment,
      organisationId: this.organisationId,
      settings: this.settings,
      client: actor,
      clientSessionHash: staffSession?.hash,
      clientIdentity: identity,
      handoverId,
      requestId,
    });
  }
  async provision(actor, input, requestId) {
    return transaction(this.pool, async client => {
      // Superadmin may provision ordinary business staff under the approved
      // launch policy. Verified issuer/subject and tenant binding still apply.
      const current = await this.actor(client, actor, actor.role === "platform_admin" ? "staff.stage" : "staff.manage");
      const active = ["owner", "platform_admin"].includes(current.role);
      const id = randomUUID();
      await client.query("INSERT INTO twe.staff_users(id,organisation_id,issuer,subject,access_audience,role,active) VALUES($1,$2,$3,$4,$5,'editor',$6)", [id,this.organisationId,this.settings.issuer,input.subject,this.settings.audience,active]);
      await this.audit(client, current, active ? "staff.provisioned" : "staff.staged", id, requestId);
      return { id, role: "editor", active };
    });
  }
  async changeStaff(actor, id, active, requestId) {
    return transaction(this.pool, async client => {
      await lockStaff(client,this.organisationId);
      const current = await this.actor(client, actor, actor.role === "platform_admin" ? "staff.revoke" : "staff.manage");
      const target = (await client.query('SELECT id,role,active FROM twe.staff_users WHERE organisation_id=$1 AND id=$2 FOR UPDATE',[this.organisationId,id])).rows[0];
      if (!target || target.role === 'platform_admin' || (target.role === 'owner' && !hasPermission(current,'staff.roles.manage',this.organisationId))) denied();
      await protectLastOwner(client,this.organisationId,target,target.role,active);
      const result = await client.query("UPDATE twe.staff_users SET active=$3 WHERE organisation_id=$1 AND id=$2 RETURNING id,role,active", [this.organisationId,id,active]);
      if (!result.rowCount) denied();
      await invalidateStaffAccess(client,this.organisationId,id,{invitations:!active});
      await this.audit(client,current,active ? "staff.activated" : "staff.revoked",id,requestId);
      return result.rows[0];
    });
  }
  async changeRole(actor,id,input,requestId) {
    return transaction(this.pool,async client => {
      await lockStaff(client,this.organisationId);
      const current = await this.actor(client,actor,'staff.roles.manage');
      const target = (await client.query('SELECT id,role,active FROM twe.staff_users WHERE organisation_id=$1 AND id=$2 FOR UPDATE',[this.organisationId,id])).rows[0];
      if (!target || target.role === 'platform_admin' || id === current.id || !['owner','editor'].includes(input.role)) denied();
      if (target.role !== input.expectedRole) throw new ContentError(409,'conflict','This role changed. Refresh staff before trying again.');
      if (target.role === input.role) return target;
      await protectLastOwner(client,this.organisationId,target,input.role,target.active);
      await client.query('UPDATE twe.staff_users SET role=$3 WHERE organisation_id=$1 AND id=$2',[this.organisationId,id,input.role]);
      await invalidateStaffAccess(client,this.organisationId,id,{invitations:input.role==='editor'});
      const changeId = await recordRoleChange(client,{organisationId:this.organisationId,actorId:current.id,userId:id,previousRole:target.role,nextRole:input.role,approvalReference:input.approvalReference,requestId});
      await this.audit(client,current,'staff.role_changed',changeId,requestId);
      return {...target,role:input.role};
    });
  }
  async grantSupport(actor, input, requestId) {
    return transaction(this.pool, async client => {
      const current = await this.actor(client,actor,"support.approve");
      const target = await client.query("SELECT id FROM twe.staff_users WHERE organisation_id=$1 AND id=$2 AND role='platform_admin' AND active=true FOR SHARE", [this.organisationId,input.userId]);
      if (!target.rowCount || input.userId === current.id) denied();
      const id=randomUUID();
      await client.query("INSERT INTO twe.support_grants(id,organisation_id,user_id,approved_by,permission,reason_reference,expires_at) VALUES($1,$2,$3,$4,'enquiries.read',$5,now()+$6*interval '1 minute')", [id,this.organisationId,input.userId,current.id,input.reasonReference,input.minutes]);
      await this.audit(client,current,"support.approved",id,requestId);
      return { id };
    });
  }
  async revokeSupport(actor, id, requestId) {
    return transaction(this.pool, async client => {
      const current = await this.actor(client,actor,"support.approve");
      const result = await client.query("UPDATE twe.support_grants SET revoked_at=now() WHERE organisation_id=$1 AND id=$2 AND revoked_at IS NULL RETURNING id",[this.organisationId,id]);
      if (!result.rowCount) denied();
      await this.audit(client,current,"support.revoked",id,requestId);
    });
  }
  async supportGrant(userId) {
    const { rows }=await this.pool.query(`SELECT g.* FROM twe.support_grants g JOIN twe.staff_users a ON a.organisation_id=g.organisation_id AND a.id=g.approved_by
      WHERE g.organisation_id=$1 AND g.user_id=$2 AND g.revoked_at IS NULL AND g.expires_at>now() AND a.active=true AND a.role='owner' ORDER BY g.expires_at DESC LIMIT 1`,[this.organisationId,userId]);
    return rows[0];
  }
  async auditSupportUse(actor, grant, requestId) {
    if (!validSupportGrant(grant,actor,"enquiries.read",this.organisationId)) denied();
    await this.audit(this.pool,actor,"support.enquiries_read",grant.id,requestId);
  }
  async staff(actor, search = "") {
    await this.actor(this.pool,actor,actor.role === "platform_admin" ? "staff.stage" : "staff.manage");
    const {rows}=await this.pool.query(`SELECT u.id,u.role,u.active,u.created_at,identity.invited_email AS email,
      p.first_name,p.last_name,p.preferred_name
      FROM twe.staff_users u
      LEFT JOIN twe.staff_profiles p ON p.organisation_id=u.organisation_id AND p.user_id=u.id
      LEFT JOIN LATERAL (
        SELECT i.invited_email FROM twe.staff_invitations i
        WHERE i.organisation_id=u.organisation_id AND i.issuer=u.issuer AND i.subject=u.subject
          AND i.audience IS NOT DISTINCT FROM u.access_audience AND i.accepted_at IS NOT NULL
          AND i.invited_email IS NOT NULL
        ORDER BY i.accepted_at DESC LIMIT 1
      ) identity ON true
      WHERE u.organisation_id=$1 AND ($2='' OR lower(coalesce(p.preferred_name,'') || ' ' || coalesce(p.first_name,'') || ' ' || coalesce(p.last_name,'') || ' ' || coalesce(identity.invited_email,'') || ' ' || u.role) LIKE '%' || lower($2) || '%')
      ORDER BY u.created_at DESC LIMIT 100`,[this.organisationId,search.trim()]);
    const normalized=search.trim().toLowerCase();
    return rows.map(row => row.id === actor.id && actor.email ? { ...row, email: actor.email } : row)
      .map(row => ({
        reference: staffReference(row.id), role: row.role, active: row.active, createdAt: row.created_at,
        email: row.email || null, firstName: row.first_name || "", lastName: row.last_name || "", preferredName: row.preferred_name || "",
        displayName: row.preferred_name || [row.first_name,row.last_name].filter(Boolean).join(" ") || row.email || "Staff account",
        ...(actor.role === "platform_admin" ? { technicalDetails: { userId: row.id } } : {}),
      })).filter(row => !normalized || [row.displayName,row.email,row.role].some(value => String(value || "").toLowerCase().includes(normalized)));
  }
  async diagnostics(actor, requestId) {
    await this.actor(this.pool,actor,"system.read");
    const jobs=await this.pool.query("SELECT status,count(*)::int AS count FROM twe.publication_jobs WHERE organisation_id=$1 AND environment=$2 GROUP BY status",[this.organisationId,this.environment]);
    const notifications=await this.pool.query("SELECT status,count(*)::int AS count FROM twe.notification_outbox WHERE organisation_id=$1 GROUP BY status",[this.organisationId]);
    await this.audit(this.pool,actor,"system.diagnostics_read",null,requestId);
    return { environment:this.environment, database:"reachable", authentication:"cloudflare_access", hostedAcceptance:"pending", publication:jobs.rows, notifications:notifications.rows };
  }
  async revokeSessions(actor, userId, requestId) {
    return transaction(this.pool, async client => {
      const current=await this.actor(client,actor,actor.role === "owner" ? "staff.manage" : "maintenance.revoke_sessions");
      const target=await client.query("SELECT id,role FROM twe.staff_users WHERE organisation_id=$1 AND id=$2 FOR UPDATE",[this.organisationId,userId]);
      if (!target.rowCount || (current.role === "owner" && target.rows[0].role !== "editor")) denied();
      await client.query("UPDATE twe.staff_sessions SET revoked_at=now() WHERE organisation_id=$1 AND user_id=$2 AND revoked_at IS NULL",[this.organisationId,userId]);
      await client.query("UPDATE twe.support_grants SET revoked_at=now() WHERE organisation_id=$1 AND user_id=$2 AND revoked_at IS NULL",[this.organisationId,userId]);
      await this.audit(client,current,current.role === "owner" ? "staff.sessions_revoked" : "system.sessions_revoked",userId,requestId);
    });
  }
  async securityEvents(actor, requestId) {
    await this.actor(this.pool,actor,"security.read");
    const {rows}=await this.pool.query(`SELECT a.id,a.action,a.actor_id,a.record_id,a.request_id,a.created_at,
      p.preferred_name,p.first_name,p.last_name FROM twe.audit_records a
      LEFT JOIN twe.staff_profiles p ON p.organisation_id=a.organisation_id AND p.user_id=a.actor_id
      WHERE a.organisation_id=$1 AND (a.action LIKE 'auth.%' OR a.action LIKE 'staff.%' OR a.action LIKE 'support.%' OR a.action LIKE 'system.%')
      ORDER BY a.created_at DESC LIMIT 100`,[this.organisationId]);
    await this.audit(this.pool,actor,"system.security_read",null,requestId);
    return rows.map(row=>({
      reference:`ACT-${new Date(row.created_at).toISOString().slice(0,10).replaceAll("-","")}-${String(row.id).slice(0,6).toUpperCase()}`,
      action:row.action,created_at:row.created_at,
      actorName:row.preferred_name || [row.first_name,row.last_name].filter(Boolean).join(" ") || (row.actor_id ? "Staff member" : "System"),
      technicalDetails:{auditId:row.id,actorId:row.actor_id,recordId:row.record_id,requestId:row.request_id},
    }));
  }
  async staffEvents(actor) {
    const current=await this.actor(this.pool,actor,"staff.manage");
    const rows=(await this.pool.query(`SELECT a.id,a.action,a.actor_id,a.record_id,a.request_id,a.created_at,
      p.preferred_name,p.first_name,p.last_name FROM twe.audit_records a
      LEFT JOIN twe.staff_profiles p ON p.organisation_id=a.organisation_id AND p.user_id=a.actor_id
      WHERE a.organisation_id=$1 AND a.action LIKE 'staff.%' AND ($2::boolean OR a.action NOT LIKE 'staff.bootstrap.%')
      ORDER BY a.created_at DESC LIMIT 100`,[this.organisationId,current.role==='platform_admin'])).rows;
    return rows.map(row=>({
      reference:`ACT-${new Date(row.created_at).toISOString().slice(0,10).replaceAll("-","")}-${String(row.id).slice(0,6).toUpperCase()}`,
      action:row.action,created_at:row.created_at,
      actorName:row.preferred_name || [row.first_name,row.last_name].filter(Boolean).join(" ") || (row.actor_id ? "Staff member" : "System"),
      ...(current.role==='platform_admin'?{technicalDetails:{auditId:row.id,actorId:row.actor_id,recordId:row.record_id,requestId:row.request_id}}:{}),
    }));
  }
}
