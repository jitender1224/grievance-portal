import type { RequestHandler } from 'express';
import type { CatalogService } from './catalog.service.js';

/** Thin HTTP mapping only (add-api-module step 3). */
export function catalogController(service: CatalogService) {
  return {
    listCategories: (async (_req, res) => {
      res.json({ items: await service.listCategories() });
    }) satisfies RequestHandler,
  };
}
