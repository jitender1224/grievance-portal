import { Router } from 'express';
import type { AppDeps } from '../../app.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { catalogController } from './catalog.controller.js';
import { createCatalogService } from './catalog.service.js';

/** /api/categories - read-only list for the submission form. Any logged-in role (C3: explicit roles). */
export function catalogRouter(deps: AppDeps): Router {
  const router = Router();
  const c = catalogController(createCatalogService());
  router.get('/', requireAuth(deps), requireRole('CITIZEN', 'OFFICER', 'ADMIN'), c.listCategories);
  return router;
}
