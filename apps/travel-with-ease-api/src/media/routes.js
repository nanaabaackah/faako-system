import express, { Router } from "express";
import { z } from "zod";
import {
  createErrorResponse,
  createSuccessResponse,
} from "@faako/api-contracts";
import { ContentError } from "../content/schema.js";
import { MAX_UPLOAD_BYTES } from "./images.js";
import { driveId } from "./drive.js";
import { mediaMetadataSchema } from "./service.js";

export async function importDriveBatch(service, items, staff, requestId) {
  const results = [];
  for (const item of items) {
    try {
      const imported = await service.importDrive(item, staff, requestId);
      results.push({
        fileId: item.fileId,
        status: imported.unchanged ? "unchanged" : "imported",
        ...imported,
      });
    } catch (cause) {
      results.push({
        fileId: item.fileId,
        status: "failed",
        message:
          cause instanceof ContentError
            ? cause.message
            : "This image could not be imported. Refresh the folder and retry.",
      });
    }
  }
  return results;
}

export function mediaRoutes({ service, auth }) {
  const router = Router();
  router.use(auth.requirePermission("media.read"));
  const id = (value) => z.string().uuid().parse(value);
  router.get("/", async (req, res) =>
    res.json(
      createSuccessResponse(await service.list(z.enum(["photo", "brand"]).optional().parse(req.query.kind)), { requestId: req.requestId }),
    ),
  );
  router.get(
    "/drive",
    auth.requirePermission("media.write"),
    async (req, res) => {
      const pageToken = z
        .string()
        .max(2048)
        .parse(req.query.pageToken || "");
      const folderId = req.query.folderId === undefined ? undefined : driveId.parse(req.query.folderId);
      res.json(
        createSuccessResponse(await service.listDrive(pageToken, folderId), {
          requestId: req.requestId,
        }),
      );
    },
  );
  router.post(
    "/drive/import",
    auth.requireMutation,
    auth.requirePermission("media.write"),
    async (req, res) => {
      const input = mediaMetadataSchema
        .extend({
          fileId: driveId,
          version: z.string().regex(/^\d{1,30}$/),
        })
        .strict()
        .parse(req.body);
      res
        .status(201)
        .json(
          createSuccessResponse(
            await service.importDrive(input, req.staff, req.requestId),
            { requestId: req.requestId },
          ),
        );
    },
  );
  router.post(
    "/drive/import-batch",
    auth.requireMutation,
    auth.requirePermission("media.write"),
    async (req, res) => {
      const itemSchema = mediaMetadataSchema.extend({
        fileId: driveId,
        version: z.string().regex(/^\d{1,30}$/),
      }).strict();
      const input = z.object({ items: z.array(itemSchema).min(1).max(10) }).strict().parse(req.body);
      const results = await importDriveBatch(
        service,
        input.items,
        req.staff,
        req.requestId,
      );
      res.status(200).json(createSuccessResponse({ results }, { requestId: req.requestId }));
    },
  );
  // HEIC/HEIF only: the original, for the CMS to convert to JPEG.
  router.get(
    "/drive/:id/source",
    auth.requirePermission("media.write"),
    async (req, res) => {
      const source = await service.driveSource(driveId.parse(req.params.id));
      res.setHeader("Content-Type", source.mimeType);
      res.setHeader("Content-Disposition", "attachment; filename=drive-source.heic");
      res.setHeader("Cache-Control", "private, no-store");
      res.send(source.bytes);
    },
  );
  router.post(
    "/drive/:id/import-converted",
    auth.requireMutation,
    auth.requirePermission("media.write"),
    express.raw({ type: () => true, limit: MAX_UPLOAD_BYTES, inflate: false }),
    async (req, res) => {
      let alt;
      try {
        alt = decodeURIComponent(req.get("X-Media-Alt") || "");
      } catch {
        throw new ContentError(400, "validation_error", "Image metadata is invalid.");
      }
      const input = mediaMetadataSchema
        .extend({ fileId: driveId, version: z.string().regex(/^\d{1,30}$/) })
        .strict()
        .parse({ fileId: req.params.id, version: req.query.version, alt });
      res.status(201).json(
        createSuccessResponse(
          await service.importConvertedDrive(input, req.body, req.get("Content-Type"), req.staff, req.requestId),
          { requestId: req.requestId },
        ),
      );
    },
  );
  router.get(
    "/drive/:id/preview",
    auth.requirePermission("media.write"),
    async (req, res) => {
      const bytes = await service.previewDrive(driveId.parse(req.params.id));
      res.setHeader("Content-Type", "image/webp");
      res.setHeader("Content-Disposition", "inline; filename=drive-preview.webp");
      res.setHeader("Cache-Control", "private, max-age=300");
      res.send(bytes);
    },
  );
  router.get("/:id/preview", async (req, res) => {
    const bytes = await service.preview(id(req.params.id));
    res.setHeader("Content-Type", "image/webp");
    res.setHeader("Content-Disposition", "inline; filename=preview.webp");
    res.setHeader("Cache-Control", "private, no-store");
    res.send(bytes);
  });
  const upload = async (req, res) => {
    let metadata;
    try {
      metadata = {
        alt: decodeURIComponent(req.get("X-Media-Alt") || ""),
        rights: req.get('X-Media-Rights') ? decodeURIComponent(req.get('X-Media-Rights')) : undefined,
      };
    } catch {
      throw new ContentError(
        400,
        "validation_error",
        "Image metadata is invalid.",
      );
    }
    const result = await service.upload(
      req.body,
      req.get("Content-Type"),
      metadata,
      req.staff,
      req.requestId,
      req.params.id ? id(req.params.id) : null,
    );
    res
      .status(201)
      .json(createSuccessResponse(result, { requestId: req.requestId }));
  };
  router.post(
    "/upload",
    auth.requireMutation,
    auth.requirePermission("media.write"),
    express.raw({ type: () => true, limit: MAX_UPLOAD_BYTES, inflate: false }),
    upload,
  );
  router.post(
    "/logo/upload",
    auth.requireMutation,
    auth.requirePermission("media.write"),
    express.raw({ type: () => true, limit: MAX_UPLOAD_BYTES, inflate: false }),
    async (req, res) => {
      let metadata;
      try {
        metadata = {
          alt: decodeURIComponent(req.get("X-Media-Alt") || ""),
          rights: req.get("X-Media-Rights")
            ? decodeURIComponent(req.get("X-Media-Rights"))
            : undefined,
        };
      } catch {
        throw new ContentError(400, "validation_error", "Image metadata is invalid.");
      }
      const result = await service.uploadLogo(
        req.body,
        req.get("Content-Type"),
        metadata,
        req.staff,
        req.requestId,
      );
      res.status(201).json(createSuccessResponse(result, { requestId: req.requestId }));
    },
  );
  router.post(
    "/:id/replace",
    auth.requireMutation,
    auth.requirePermission("media.write"),
    express.raw({ type: () => true, limit: MAX_UPLOAD_BYTES, inflate: false }),
    upload,
  );
  router.post(
    "/:id/edit-brand",
    auth.requireMutation,
    auth.requirePermission("media.write"),
    async (req, res) => {
      const margin = z.number().min(0).max(99);
      const settings = z.object({ left: margin, top: margin, right: margin, bottom: margin, width: z.number().int().min(1).max(1920).optional(), rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).default(0), removeBackground: z.boolean().default(false) }).strict()
        .refine(value => value.left + value.right < 100 && value.top + value.bottom < 100).parse(req.body);
      res.status(200).json(createSuccessResponse(await service.editBrand(id(req.params.id), settings, req.staff, req.requestId), { requestId: req.requestId }));
    },
  );
  router.post(
    "/:id/classify",
    auth.requireMutation,
    auth.requirePermission("media.write"),
    async (req, res) => {
      const { kind } = z.object({ kind: z.enum(["photo", "brand"]) }).strict().parse(req.body);
      res.json(createSuccessResponse(await service.classify(id(req.params.id), kind, req.staff, req.requestId), { requestId: req.requestId }));
    },
  );
  router.post(
    "/:id/archive",
    auth.requireMutation,
    auth.requirePermission("media.write"),
    async (req, res) => {
      await service.archive(id(req.params.id), req.staff, req.requestId);
      res.json(
        createSuccessResponse({ archived: true }, { requestId: req.requestId }),
      );
    },
  );
  router.use((error, req, res, next) => {
    if (!(error instanceof z.ZodError) && !(error instanceof ContentError))
      return next(error);
    res
      .status(error.status || 400)
      .json(
        createErrorResponse(
          {
            code: error.code || "validation_error",
            message:
              error instanceof z.ZodError
                ? "Check the image details."
                : error.message,
            ...(req.staff?.role === "platform_admin" && error.technicalDetails
              ? { details: { technicalDetails: error.technicalDetails } }
              : {}),
          },
          { requestId: req.requestId },
        ),
      );
  });
  return router;
}
