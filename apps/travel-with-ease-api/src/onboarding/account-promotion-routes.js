import { Router } from "express";
import { z } from "zod";
import { createSuccessResponse, createErrorResponse } from "@faako/api-contracts";
import { ContentError } from "../content/schema.js";
import { accountBundleSchema } from "./account-promotion.js";

export function accountPromotionRoutes(service, auth) {
  const router = Router();
  const send = (req, res, data) => res.set("Cache-Control", "private, no-store").json(createSuccessResponse(data, { requestId: req.requestId }));
  router.get("/account-promotion/status", auth.requireStaff, (req, res) => send(req, res, { available: service.canExport(req.staff, req.staffIdentity) }));
  router.post("/account-promotion/export", auth.requireStaff, auth.requireMutation, async (req, res) => {
    z.object({ confirmed: z.literal(true) }).strict().parse(req.body);
    send(req, res, await service.exportAccount(req.staff, req.staffIdentity, req.requestId));
  });
  router.post("/activation/import-account", auth.requireAccessIdentity, auth.requireAccessMutation, async (req, res) => {
    const { bundle } = z.object({ bundle: accountBundleSchema, confirmed: z.literal(true) }).strict().parse(req.body);
    send(req, res, await service.importAccount(bundle, req.accessIdentity, req.requestId));
  });
  router.use((error, req, res, next) => {
    if (!(error instanceof ContentError) && !(error instanceof z.ZodError) && error.code !== "23505") return next(error);
    res.set("Cache-Control", "private, no-store").status(error.status || (error.code === "23505" ? 409 : 400)).json(createErrorResponse({
      code: error instanceof ContentError ? error.code : error.code === "23505" ? "conflict" : "validation_error",
      message: "Account promotion could not be completed. Check the release authorization and account status.",
    }, { requestId: req.requestId }));
  });
  return router;
}
