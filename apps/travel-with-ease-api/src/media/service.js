import { randomUUID } from "node:crypto";
import { z } from "zod";
import { transaction } from "../db/database.js";
import { appendAudit } from "../audit.js";
import { ContentError } from "../content/schema.js";
import { CONVERTIBLE_DRIVE_MIME_TYPES } from "./drive.js";
import { prepareImage, prepareImagePreview, prepareLogoBackground, editBrandImage, imageSize, inspectHeifSource, matchesSourceShape, MAX_UPLOAD_BYTES } from "./images.js";

export const mediaMetadataSchema = z
  .object({
    alt: z.string().trim().min(1).max(500),
    rights: z.string().trim().min(1).max(2000).default('TWE-owned photography; supplied by Travel With Ease.'),
  })
  .strict();

export class MediaService {
  constructor(pool, organisationId, store, logger, drive = null) {
    this.pool = pool;
    this.organisationId = organisationId;
    this.store = store;
    this.logger = logger;
    this.drive = drive;
    this.processing = 0;
    this.driveImporting = false;
    this.driveSourceReads = 0;
    this.syncStatus = null;
  }
  async list(kind = null) {
    const { rows } = await this.pool.query(
      "SELECT id, alt_text, rights, width, height, byte_size, created_at, asset_kind FROM twe.media WHERE organisation_id = $1 AND archived_at IS NULL AND ($2::text IS NULL OR asset_kind = $2) ORDER BY created_at DESC LIMIT 100",
      [this.organisationId, kind],
    );
    return {
      configured: Boolean(this.store),
      driveConfigured: Boolean(this.store && this.drive),
      ...(this.syncStatus ? { driveSync: this.syncStatus() } : {}),
      items: rows,
    };
  }
  async get(id) {
    const { rows } = await this.pool.query(
      "SELECT * FROM twe.media WHERE organisation_id = $1 AND id = $2",
      [this.organisationId, id],
    );
    if (!rows[0]) throw new ContentError(404, "not_found", "Image not found.");
    return rows[0];
  }
  async upload(
    bytes,
    type,
    metadata,
    actor,
    requestId,
    replaceId,
    source = null,
    automatic = false,
    assetKind = "photo",
  ) {
    if (!this.store)
      throw new ContentError(
        503,
        "service_unavailable",
        "Private image storage is not configured.",
      );
    if (actor.organisationId !== this.organisationId)
      throw new ContentError(
        403,
        "permission_error",
        "Organisation access denied.",
      );
    if (this.processing >= 2)
      throw new ContentError(
        429,
        "rate_limited",
        "Image processing is busy. Please retry shortly.",
      );
    if (!actor.id && (!automatic || !source || actor.id !== null))
      throw new ContentError(403, "permission_error", "Media creator is required.");
    const fields = mediaMetadataSchema.parse(metadata);
    this.processing += 1;
    const keys = [];
    try {
      // Reserve capacity before the first await, including replacement lookup.
      if (replaceId) assetKind = (await this.get(replaceId)).asset_kind || assetKind;
      const outputs = await prepareImage(bytes, type);
      const id = randomUUID();
      const variants = [];
      for (const output of outputs) {
        const key = `${this.organisationId}/${id}/${output.variant}.webp`;
        keys.push(key);
        await this.store.put(key, output.bytes);
        variants.push({
          key,
          width: output.width,
          height: output.height,
          variant: output.variant,
        });
      }
      const original = outputs.at(-1);
      await transaction(this.pool, async (client) => {
        await client.query(
          `INSERT INTO twe.media (id, organisation_id, object_key, mime_type, byte_size, width, height, alt_text, rights, derivatives, created_by, source_folder_id, source_file_id, source_version, source_checksum, asset_kind)
          VALUES ($1, $2, $3, 'image/webp', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
          [
            id,
            this.organisationId,
            variants.at(-1).key,
            original.bytes.length,
            original.width,
            original.height,
            fields.alt,
            fields.rights,
            JSON.stringify(variants),
            actor.id,
            source?.folderId ?? null,
            source?.fileId ?? null,
            source?.version ?? null,
            source?.checksum ?? null,
            assetKind,
          ],
        );
        await appendAudit(client, {
          organisationId: this.organisationId,
          actorId: actor.id,
          action: automatic
            ? "media.drive_synced"
            : source ? "media.drive_imported"
            : replaceId
              ? "media.replacement_created"
              : "media.uploaded",
          recordId: id,
          requestId,
        });
      });
      return {
        id,
        alt_text: fields.alt,
        width: original.width,
        height: original.height,
        replacedId: replaceId || null,
        asset_kind: assetKind,
      };
    } catch (error) {
      for (const key of keys) {
        try {
          await this.store.remove(key);
        } catch {
          this.logger?.error(
            { eventName: "media.orphan_cleanup_failed", requestId },
            "Image cleanup needs operator review",
          );
        }
      }
      throw error;
    } finally {
      this.processing -= 1;
    }
  }
  async uploadLogo(bytes, type, metadata, actor, requestId) {
    const fields = mediaMetadataSchema.parse(metadata);
    const prepared = await prepareLogoBackground(bytes, type);
    const original = await this.upload(
      bytes,
      type,
      fields,
      actor,
      requestId,
      null, null, false, "brand",
    );
    if (!prepared.changed) {
      return {
        original,
        processed: null,
        background: prepared.reason,
      };
    }
    try {
      const processed = await this.upload(
        prepared.bytes,
        "image/webp",
        { ...fields, alt: `${fields.alt} — transparent background` },
        actor,
        requestId,
        null, null, false, "brand",
      );
      return {
        original,
        processed,
        background: prepared.reason,
      };
    } catch {
      this.logger?.error(
        { eventName: "media.logo_processing_store_failed", requestId },
        "Processed logo could not be stored",
      );
      return {
        original,
        processed: null,
        background: "processed_copy_unavailable",
      };
    }
  }
  async listDrive(pageToken = "", folderId) {
    if (!this.drive || !this.store)
      return { configured: false, items: [], nextPageToken: "" };
    const result = await this.drive.list(pageToken, folderId);
    const eligible = result.items.filter(item => item.eligible);
    const { rows } = eligible.length ? await this.pool.query(
      "SELECT id, source_file_id, source_version, archived_at FROM twe.media WHERE organisation_id=$1 AND source_folder_id=$2 AND (source_file_id, source_version) IN (SELECT * FROM unnest($3::text[], $4::text[]))",
      [
        this.organisationId,
        this.drive.config.folderId,
        eligible.map((item) => item.id),
        eligible.map((item) => item.version),
      ],
    ) : { rows: [] };
    return {
      ...result,
      configured: true,
      items: result.items.map((item) => {
        if (!item.eligible) return item;
        const existing = rows.find(
          (row) =>
            row.source_file_id === item.id &&
            row.source_version === item.version,
        );
        return {
          ...item,
          importedId: existing?.archived_at ? null : existing?.id || null,
          archived: Boolean(existing?.archived_at),
        };
      }),
    };
  }
  async driveRevision(source) {
    const { rows } = await this.pool.query(
      "SELECT id, archived_at, source_checksum FROM twe.media WHERE organisation_id=$1 AND source_folder_id=$2 AND source_file_id=$3 AND source_version=$4",
      [this.organisationId, source.folderId, source.fileId, source.version],
    );
    if (rows[0]?.archived_at)
      throw new ContentError(
        409,
        "conflict",
        "This Drive revision was archived. Use a newer source revision or upload a reviewed image.",
      );
    if (rows[0] && rows[0].source_checksum !== source.checksum)
      throw new ContentError(
        409,
        "conflict",
        "The Drive revision no longer matches the imported image. Refresh and review its source.",
      );
    return rows[0];
  }
  async previewDrive(id) {
    if (!this.drive)
      throw new ContentError(
        503,
        "service_unavailable",
        "Google Drive image previews are not configured.",
      );
    const file = await this.drive.metadata(id, { anyType: true });
    // The server can't decode HEIC, so it shows Drive's own thumbnail instead.
    if (CONVERTIBLE_DRIVE_MIME_TYPES.includes(file.mimeType)) {
      const thumbnail = await this.drive.thumbnail(file);
      return prepareImagePreview(thumbnail.bytes, thumbnail.type);
    }
    const bytes = await this.drive.download(file);
    return prepareImagePreview(bytes, file.mimeType);
  }
  // The original HEIC/HEIF bytes, for the CMS to convert. Same folder,
  // revision and checksum checks as an import; two reads at a time at most.
  async driveSource(id) {
    if (!this.drive || !this.store)
      throw new ContentError(
        503,
        "service_unavailable",
        "Google Drive image import is not configured.",
      );
    if (this.driveSourceReads >= 2)
      throw new ContentError(
        429,
        "rate_limited",
        "Drive photos are already being read. Try again shortly.",
      );
    this.driveSourceReads += 1;
    try {
      const file = await this.drive.metadata(id, { convertible: true });
      const bytes = await this.drive.download(file);
      await inspectHeifSource(bytes);
      return { bytes, mimeType: file.mimeType };
    } finally {
      this.driveSourceReads -= 1;
    }
  }
  async importDrive(input, actor, requestId) {
    return this.#importDrive(input, actor, requestId, false);
  }
  // A Drive HEIC/HEIF photo the CMS converted to JPEG. The server reads the
  // Drive original again, so the stored source revision and checksum are its
  // own, and keeps the copy only if it has the original's shape.
  async importConvertedDrive(input, bytes, type, actor, requestId) {
    if (String(type || "").split(";", 1)[0].trim().toLowerCase() !== "image/jpeg")
      throw new ContentError(400, "validation_error", "Send the converted photo as a JPEG.");
    if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > MAX_UPLOAD_BYTES)
      throw new ContentError(413, "validation_error", "Choose an image up to 8 MiB.");
    return this.#importDrive(input, actor, requestId, false, bytes);
  }
  // Server scheduler only. No HTTP route accepts a system identity or this flag.
  async syncDrive(input, requestId) {
    return this.#importDrive(input, { id: null, organisationId: this.organisationId }, requestId, true);
  }
  async #importDrive(input, actor, requestId, automatic, converted = null) {
    if (actor.organisationId !== this.organisationId)
      throw new ContentError(
        403,
        "permission_error",
        "Organisation access denied.",
      );
    if (!this.drive || !this.store)
      throw new ContentError(
        503,
        "service_unavailable",
        "Google Drive image import is not configured.",
      );
    if (this.driveImporting)
      throw new ContentError(
        429,
        "rate_limited",
        "A Drive image is already being imported. Wait for it to finish.",
      );
    this.driveImporting = true;
    try {
      const file = await this.drive.metadata(input.fileId, { convertible: Boolean(converted) });
      if (file.version !== input.version)
        throw new ContentError(
          409,
          "conflict",
          "This Drive image changed. Refresh the folder before importing.",
        );
      const source = {
        folderId: this.drive.config.folderId,
        fileId: file.id,
        version: file.version,
        checksum: file.md5Checksum,
      };
      const existing = await this.driveRevision(source);
      if (existing) return { id: existing.id, unchanged: true };
      const alt = automatic ? file.description?.trim() : input.alt;
      if (automatic && (!alt || alt.length > 500)) return { needsDescription: true };
      const fields = mediaMetadataSchema.parse({
        alt,
        rights: 'TWE-owned photography; approved TWE Drive folder.',
      });
      const bytes = await this.drive.download(file);
      if (converted) {
        const original = await inspectHeifSource(bytes);
        if (!matchesSourceShape(original, await imageSize(converted)))
          throw new ContentError(
            400,
            "validation_error",
            "The converted photo does not match the Drive original. Refresh the folder and import it again.",
          );
      }
      try {
        const asset = await this.upload(
          converted || bytes,
          converted ? "image/jpeg" : file.mimeType,
          fields,
          actor,
          requestId,
          null,
          source,
          automatic,
        );
        return { ...asset, unchanged: false };
      } catch (error) {
        // Another API replica can win this immutable source revision's unique key.
        // upload already cleans up only this attempt's newly generated R2 objects.
        if (
          error.code !== "23505" ||
          error.constraint !== "media_drive_revision_unique"
        )
          throw error;
        const winner = await this.driveRevision(source);
        if (!winner) throw error;
        return { id: winner.id, unchanged: true };
      }
    } finally {
      this.driveImporting = false;
    }
  }
  async editBrand(id, settings, actor, requestId) {
    if (actor.organisationId !== this.organisationId)
      throw new ContentError(403, "permission_error", "Organisation access denied.");
    if (!this.store) throw new ContentError(503, "service_unavailable", "Private image storage is not configured.");
    const original = await this.get(id);
    if (original.asset_kind !== "brand" || original.archived_at)
      throw new ContentError(400, "validation_error", "Choose an active brand asset.");
    if (this.processing >= 2) throw new ContentError(429, "rate_limited", "Image processing is busy. Please retry shortly.");
    if (!actor.id) throw new ContentError(403, "permission_error", "Media editor is required.");
    this.processing += 1;
    const keys = [];
    try {
      const bytes = await editBrandImage(await this.store.get(original.object_key), settings);
      const outputs = await prepareImage(bytes, "image/webp");
      const generation = randomUUID();
      const variants = [];
      // Stage every derivative before atomically updating the existing media record.
      for (const output of outputs) {
        const key = `${this.organisationId}/${id}/${generation}/${output.variant}.webp`;
        keys.push(key);
        await this.store.put(key, output.bytes);
        variants.push({ key, width: output.width, height: output.height, variant: output.variant });
      }
      const largest = outputs.at(-1);
      await transaction(this.pool, async client => {
        const updated = await client.query(
          "UPDATE twe.media SET object_key = $3, derivatives = $4, width = $5, height = $6, byte_size = $7 WHERE organisation_id = $1 AND id = $2 AND object_key = $8 AND asset_kind = 'brand' AND archived_at IS NULL RETURNING id",
          [this.organisationId, id, variants.at(-1).key, JSON.stringify(variants), largest.width, largest.height, largest.bytes.length, original.object_key],
        );
        if (!updated.rowCount) throw new ContentError(409, "conflict", "This asset changed while you were editing. Reopen it and try again.");
        await appendAudit(client, { organisationId: this.organisationId, actorId: actor.id, action: "media.brand_edited", recordId: id, requestId });
      });
      // Preserve previous objects for any publication already reading them.
      return { id, alt_text: original.alt_text, rights: original.rights, width: largest.width, height: largest.height, byte_size: largest.bytes.length, created_at: original.created_at, asset_kind: "brand" };
    } catch (error) {
      for (const key of keys) {
        try { await this.store.remove(key); } catch {
          this.logger?.error({ eventName: "media.orphan_cleanup_failed", requestId }, "Image cleanup needs operator review");
        }
      }
      throw error;
    } finally { this.processing -= 1; }
  }
  async classify(id, kind, actor, requestId) {
    if (actor.organisationId !== this.organisationId)
      throw new ContentError(403, "permission_error", "Organisation access denied.");
    await transaction(this.pool, async client => {
      const result = await client.query("UPDATE twe.media SET asset_kind = $3 WHERE organisation_id = $1 AND id = $2 AND archived_at IS NULL RETURNING id", [this.organisationId, id, kind]);
      if (!result.rowCount) throw new ContentError(404, "not_found", "Image not found.");
      await appendAudit(client, { organisationId: this.organisationId, actorId: actor.id, action: kind === "brand" ? "media.classified_brand" : "media.classified_photo", recordId: id, requestId });
    });
    return { id, asset_kind: kind };
  }
  async archive(id, actor, requestId) {
    if (actor.organisationId !== this.organisationId)
      throw new ContentError(
        403,
        "permission_error",
        "Organisation access denied.",
      );
    await transaction(this.pool, async (client) => {
      const row = await client.query(
        "SELECT id FROM twe.media WHERE organisation_id = $1 AND id = $2 FOR UPDATE",
        [this.organisationId, id],
      );
      if (!row.rowCount)
        throw new ContentError(404, "not_found", "Image not found.");
      const refs = await client.query(
        "SELECT media_id FROM twe.content_media WHERE organisation_id = $1 AND media_id = $2 LIMIT 1",
        [this.organisationId, id],
      );
      if (refs.rowCount)
        throw new ContentError(
          409,
          "conflict",
          "This image is retained by content history and cannot be archived.",
        );
      await client.query(
        "UPDATE twe.media SET archived_at = now() WHERE organisation_id = $1 AND id = $2",
        [this.organisationId, id],
      );
      await appendAudit(client, {
        organisationId: this.organisationId,
        actorId: actor.id,
        action: "media.archived",
        recordId: id,
        requestId,
      });
    });
  }
  // Pack access is verified against the share and revision by TravelPackClient.
  // Never serve a brand asset, archived photo, raw source or document.
  async packPhoto(id) {
    if(!this.store)return null;
    const {rows}=await this.pool.query(
      "SELECT derivatives FROM twe.media WHERE organisation_id=$1 AND id=$2 AND asset_kind='photo' AND archived_at IS NULL AND mime_type='image/webp'",
      [this.organisationId,id],
    );
    const variants=rows[0]?.derivatives;
    if(!Array.isArray(variants)||!variants.length)return null;
    const variant=variants.find(item=>item.width>=1280)||variants.at(-1);
    if(typeof variant?.key!=="string"||!variant.key.startsWith(this.organisationId+"/"+id+"/")||!variant.key.endsWith(".webp"))return null;
    return this.store.get(variant.key);
  }
  async preview(id) {
    const media = await this.get(id);
    if (!this.store)
      throw new ContentError(
        503,
        "service_unavailable",
        "Private image storage is not configured.",
      );
    return this.store.get(media.derivatives[0].key);
  }
}
