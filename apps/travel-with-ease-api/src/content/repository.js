import { randomUUID } from "node:crypto";
import { transaction } from "../db/database.js";
import { ContentError, contentForPage, pageSchema, contentMediaIds } from "./schema.js";
import { appendAudit } from "../audit.js";
import { assertImageLayoutAuthority } from "./image-layout-authority.js";
import { compareContent } from "./change-comparison.js";

const revisionReference = row => `REV-${new Date(row.created_at).toISOString().slice(0,10).replaceAll("-","")}-${String(row.id).replaceAll("-","").slice(0,12).toUpperCase()}`;

export class ContentRepository {
  constructor(pool, organisationId) { this.pool = pool; this.organisationId = organisationId; }

  async list() {
    const { rows } = await this.pool.query(`SELECT c.id, c.slug, c.version, c.draft_revision_id, c.published_revision_id, c.publication_initialized,
      c.updated_at, r.body,
      (c.draft_revision_id IS NOT NULL AND (c.draft_revision_id IS DISTINCT FROM c.published_revision_id
        OR (c.published_body IS NOT NULL AND r.body IS DISTINCT FROM c.published_body))) AS "hasUnpublishedChanges"
      FROM twe.content_items c LEFT JOIN twe.content_revisions r
      ON r.id = c.draft_revision_id AND r.organisation_id = c.organisation_id
      WHERE c.organisation_id = $1 AND c.kind = 'page' ORDER BY c.slug`, [this.organisationId]);
    return rows;
  }

  async get(page, published = false) {
    pageSchema.parse(page);
    const revisionColumn = published ? "published_revision_id" : "draft_revision_id";
    const { rows } = await this.pool.query(`SELECT c.id, c.slug, c.version, c.draft_revision_id, c.published_revision_id,
      ${published ? "COALESCE(c.published_body, r.body)" : "r.body"} AS body, r.id AS revision_id, r.created_at, r.editor_id
      FROM twe.content_items c JOIN twe.content_revisions r ON r.id = c.${revisionColumn}
      AND r.organisation_id = c.organisation_id WHERE c.organisation_id = $1 AND c.kind = 'page' AND c.slug = $2`, [this.organisationId, page]);
    return rows[0] || null;
  }

  async history(page, actor) {
    const { rows } = await this.pool.query(`SELECT r.id, r.version, r.editor_id, r.created_at,
      p.preferred_name,p.first_name,p.last_name
      FROM twe.content_revisions r JOIN twe.content_items c ON c.id = r.content_id AND c.organisation_id = r.organisation_id
      LEFT JOIN twe.staff_profiles p ON p.organisation_id=r.organisation_id AND p.user_id=r.editor_id
      WHERE c.organisation_id = $1 AND c.kind = 'page' AND c.slug = $2 ORDER BY r.version DESC LIMIT 100`, [this.organisationId, page]);
    return rows.map(row => ({
      reference: revisionReference(row), version: row.version, created_at: row.created_at,
      actorName: row.preferred_name || [row.first_name,row.last_name].filter(Boolean).join(" ") || (row.editor_id ? "Staff member" : "System"),
      ...(actor?.role === "platform_admin" ? { technicalDetails: { revisionId:row.id, editorId:row.editor_id } } : {}),
    }));
  }

  async compareDraft(page, version) {
    pageSchema.parse(page);
    const { rows } = await this.pool.query(`SELECT c.version, c.publication_initialized, c.published_revision_id,
      draft.body AS draft_body, COALESCE(c.published_body, live.body) AS published_body
      FROM twe.content_items c
      JOIN twe.content_revisions draft ON draft.id=c.draft_revision_id AND draft.organisation_id=c.organisation_id
      LEFT JOIN twe.content_revisions live ON live.id=c.published_revision_id AND live.organisation_id=c.organisation_id
      WHERE c.organisation_id=$1 AND c.kind='page' AND c.slug=$2`, [this.organisationId,page]);
    const row=rows[0];
    if (!row) throw new ContentError(404,"not_found","Saved draft not found.");
    if (row.version !== version) throw new ContentError(409,"conflict","The saved draft changed. Refresh the draft list.");
    if (!row.published_body && !row.publication_initialized)
      return { available:false, reason:"No verified CMS publication is available for this page.", changes:[] };
    if (!row.published_body && row.published_revision_id)
      return { available:false, reason:"The published snapshot is unavailable.", changes:[] };
    return { available:true, beforeLabel:row.published_body ? "Published" : "Unpublished", afterLabel:`Saved draft v${row.version}`, changes:compareContent(page,row.published_body,row.draft_body) };
  }

  async compareRevision(page, reference, actor) {
    const id = await this.resolveRevisionReference(page, reference, actor);
    const { rows } = await this.pool.query(`SELECT r.body, r.version, prior.body AS previous_body, prior.version AS previous_version
      FROM twe.content_revisions r
      JOIN twe.content_items c ON c.id=r.content_id AND c.organisation_id=r.organisation_id
      LEFT JOIN LATERAL (
        SELECT body, version FROM twe.content_revisions
        WHERE organisation_id=r.organisation_id AND content_id=r.content_id AND version<r.version
        ORDER BY version DESC LIMIT 1
      ) prior ON true
      WHERE r.organisation_id=$1 AND c.kind='page' AND c.slug=$2 AND r.id=$3`,
      [this.organisationId,page,id]);
    if (!rows[0]) throw new ContentError(404,"not_found","Revision not found.");
    const row = rows[0];
    if (!row.previous_version) return { available:false, reason:"No earlier saved revision is available.", changes:[] };
    return { available:true, beforeLabel:`Saved version ${row.previous_version}`, afterLabel:`Saved version ${row.version}`, changes:compareContent(page,row.previous_body,row.body) };
  }

  async resolveRevisionReference(page, reference, actor) {
    if (actor?.role === "platform_admin" && /^[a-f0-9-]{36}$/i.test(reference)) return reference;
    if (!/^REV-\d{8}-[A-F0-9]{12}$/.test(reference)) throw new ContentError(404,"not_found","Revision not found.");
    const {rows}=await this.pool.query(`SELECT r.id,r.created_at FROM twe.content_revisions r
      JOIN twe.content_items c ON c.id=r.content_id AND c.organisation_id=r.organisation_id
      WHERE c.organisation_id=$1 AND c.kind='page' AND c.slug=$2
      AND 'REV-' || to_char(r.created_at AT TIME ZONE 'UTC','YYYYMMDD') || '-' || upper(substr(replace(r.id::text,'-',''),1,12))=$3 LIMIT 2`,
    [this.organisationId,page,reference]);
    if(rows.length!==1) throw new ContentError(404,"not_found","Revision not found.");
    return rows[0].id;
  }

  async save(page, body, expectedVersion, actor, requestId) {
    pageSchema.parse(page);
    const validated = contentForPage(page, body);
    if (actor.organisationId !== this.organisationId) throw new ContentError(403, "permission_error", "Organisation access denied.");
    return transaction(this.pool, async (client) => {
      if (expectedVersion === 0) await client.query("INSERT INTO twe.content_items (id, organisation_id, kind, slug) VALUES ($1, $2, 'page', $3) ON CONFLICT (organisation_id, kind, slug) DO NOTHING", [randomUUID(), this.organisationId, page]);
      const { rows } = await client.query("SELECT id, version, draft_revision_id FROM twe.content_items WHERE organisation_id = $1 AND kind = 'page' AND slug = $2 FOR UPDATE", [this.organisationId, page]);
      const item = rows[0];
      if (!item || item.version !== expectedVersion) throw new ContentError(409, "conflict", "This page changed. Reload before saving.");
      const prior = item.draft_revision_id
        ? await client.query("SELECT body FROM twe.content_revisions WHERE id = $1 AND organisation_id = $2", [item.draft_revision_id, this.organisationId])
        : { rows: [] };
      assertImageLayoutAuthority(prior.rows[0]?.body || null, validated, actor);
      validated.entries = validated.entries.map(entry => ({ ...entry, id: entry.id || randomUUID() }));
      const imageIds = contentMediaIds(validated);
      for (const imageId of imageIds) {
        const media = await client.query("SELECT id FROM twe.media WHERE organisation_id = $1 AND id = $2 AND archived_at IS NULL FOR SHARE", [this.organisationId, imageId]);
        if (!media.rowCount) throw new ContentError(400, "validation_error", "Choose an available image from this organisation.");
      }
      const revisionId = randomUUID();
      await client.query("INSERT INTO twe.content_revisions (id, organisation_id, content_id, version, body, editor_id) VALUES ($1, $2, $3, $4, $5, $6)", [revisionId, this.organisationId, item.id, item.version + 1, validated, actor.id]);
      for (const imageId of imageIds) await client.query("INSERT INTO twe.content_media (organisation_id, content_id, revision_id, media_id) VALUES ($1, $2, $3, $4)", [this.organisationId, item.id, revisionId, imageId]);
      await client.query("UPDATE twe.content_items SET draft_revision_id = $1, version = version + 1, updated_at = now() WHERE organisation_id = $2 AND id = $3", [revisionId, this.organisationId, item.id]);
      await this.audit(client, actor.id, "content.saved", item.id, requestId);
      return { id: item.id, slug: page, version: item.version + 1, revisionId, body: validated };
    });
  }

  async revert(page, revisionId, expectedVersion, actor, requestId) {
    const { rows } = await this.pool.query(`SELECT r.body FROM twe.content_revisions r JOIN twe.content_items c
      ON c.id = r.content_id AND c.organisation_id = r.organisation_id WHERE c.organisation_id = $1
      AND c.slug = $2 AND c.kind = 'page' AND r.id = $3`, [this.organisationId, page, revisionId]);
    if (!rows[0]) throw new ContentError(404, "not_found", "Revision not found.");
    // A rollback creates a new immutable revision; it never mutates history or
    // claims to publish. Optimistic version checking still happens under lock.
    return this.save(page, rows[0].body, expectedVersion, actor, requestId);
  }

  async audit(client, actorId, action, recordId, requestId) {
    await appendAudit(client, { organisationId: this.organisationId, actorId, action, recordId, requestId });
  }
}
