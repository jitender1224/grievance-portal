import { Router } from 'express';
import {
  auditQuerySchema,
  createDepartmentSchema,
  createOfficerSchema,
  departmentParamsSchema,
  listOfficersQuerySchema,
  metricsQuerySchema,
  officerParamsSchema,
  updateDepartmentSchema,
  updateOfficerSchema,
} from '@grievance/shared';
import type { AppDeps } from '../../app.js';
import { RATE_LIMITS } from '../../config/rate-limits.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { limiter } from '../../middleware/rate-limit.js';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate.js';
import { adminController } from './admin.controller.js';
import { createAdminService } from './admin.service.js';
import { createAuditService } from './audit.service.js';
import { createMetricsService } from './metrics.service.js';

/** /api/admin - ADMIN only, deny by default (C3). No delete routes: departments and officers are deactivated. */
export function adminRouter(deps: AppDeps): Router {
  const router = Router();
  const c = adminController(createAdminService(deps), createAuditService(), createMetricsService(deps));
  const read = limiter(deps, RATE_LIMITS.adminReadUser);
  const write = limiter(deps, RATE_LIMITS.adminWriteUser);

  router.use(requireAuth(deps), requireRole('ADMIN'));

  router.get('/departments', read, c.listDepartments);
  router.post('/departments', write, validateBody(createDepartmentSchema), c.createDepartment);
  router.patch('/departments/:departmentId', write, validateParams(departmentParamsSchema), validateBody(updateDepartmentSchema), c.updateDepartment);

  router.get('/officers', read, validateQuery(listOfficersQuerySchema), c.listOfficers);
  router.post('/officers', write, validateBody(createOfficerSchema), c.createOfficer);
  router.patch('/officers/:userId', write, validateParams(officerParamsSchema), validateBody(updateOfficerSchema), c.updateOfficer);

  router.get('/audit', read, validateQuery(auditQuerySchema), c.audit);
  router.get('/metrics', read, validateQuery(metricsQuerySchema), c.metrics);

  return router;
}
