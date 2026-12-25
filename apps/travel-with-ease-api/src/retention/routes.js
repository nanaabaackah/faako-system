import { Router } from "express";
import { createErrorResponse, createSuccessResponse } from "@faako/api-contracts";
import { RetentionError } from "./service.js";

// Owners and Superadmins see what is due and put records on hold. Running
// the job is the worker's alone; there is no staff "run now" button.
export function retentionRoutes({ service, auth }) {
  const router = Router();
  const send = (req, res, data) => res.json(createSuccessResponse(data, { requestId: req.requestId }));
  router.use(auth.requirePermission("retention.manage"));
  router.get("/", async (req, res) => send(req, res, await service.summary()));
  router.post("/holds", auth.requireMutation, async (req, res) => send(req, res, await service.setHold(req.body, req.staff, req.requestId)));
  router.use((error, req, res, next) => {
    if (!(error instanceof RetentionError)) return next(error);
    return res.status(error.status).json(createErrorResponse({ code: error.code, message: error.message }, { requestId: req.requestId }));
  });
  return router;
}
