import { Router } from 'express';
import {
  actionSchemas,
  attachmentParamsSchema,
  createComplaintSchema,
  listComplaintsQuerySchema,
  referenceIdParamsSchema,
  type ComplaintAction,
} from '@grievance/shared';
import type { AppDeps } from '../../app.js';
import { RATE_LIMITS } from '../../config/rate-limits.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { limiter } from '../../middleware/rate-limit.js';
import { rejectOperatorKeys } from '../../middleware/sanitize.js';
import { optionalSingleUpload } from '../../middleware/upload.js';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate.js';
import { complaintController } from './complaint.controller.js';
import { createComplaintService } from './complaint.service.js';

/** Role allowed to call each action route (DESIGN.md section 1). The service checks the from-status. */
const ACTION_ROLE: Record<ComplaintAction, 'CITIZEN' | 'OFFICER' | 'ADMIN'> = {
  start: 'OFFICER',
  resolve: 'OFFICER',
  reject: 'OFFICER',
  withdraw: 'CITIZEN',
  confirm: 'CITIZEN',
  pushback: 'CITIZEN',
  assign: 'ADMIN',
  reassign: 'ADMIN',
};

/**
 * /api/complaints. Per route: session -> role -> per-user limit -> Zod (params, query, body) -> controller.
 * Ownership / department scope is applied in the repository query (C1, C2). There are deliberately no
 * PUT/PATCH/DELETE routes: history is append-only (C4).
 */
export function complaintRouter(deps: AppDeps): Router {
  const router = Router();
  const c = complaintController(createComplaintService(deps));
  const anyRole = requireRole('CITIZEN', 'OFFICER', 'ADMIN');
  const params = validateParams(referenceIdParamsSchema);
  const L = (spec: (typeof RATE_LIMITS)[keyof typeof RATE_LIMITS]) => limiter(deps, spec);

  router.use(requireAuth(deps));

  router.post(
    '/',
    requireRole('CITIZEN'),
    L(RATE_LIMITS.complaintCreateUser),
    L(RATE_LIMITS.complaintCreateDay),
    // Multipart bodies are parsed here, after the global operator check, so they are checked again (S2).
    optionalSingleUpload('attachment'),
    rejectOperatorKeys,
    validateBody(createComplaintSchema),
    c.create,
  );
  router.get('/', anyRole, validateQuery(listComplaintsQuerySchema), c.list);
  router.get('/:referenceId', anyRole, params, c.get);
  router.get('/:referenceId/events', anyRole, params, c.events);
  router.get(
    '/:referenceId/attachments/:attachmentId',
    anyRole,
    L(RATE_LIMITS.attachmentDownloadUser),
    validateParams(attachmentParamsSchema),
    c.download,
  );

  for (const action of Object.keys(ACTION_ROLE) as ComplaintAction[]) {
    router.post(
      `/:referenceId/${action}`,
      requireRole(ACTION_ROLE[action]),
      L(RATE_LIMITS.complaintActionUser),
      params,
      validateBody(actionSchemas[action]),
      c[action],
    );
  }

  return router;
}
