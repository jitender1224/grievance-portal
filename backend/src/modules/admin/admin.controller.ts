import type { Request, RequestHandler, Response } from 'express';
import type { AuditQuery, MetricsQuery } from '@grievance/shared';
import type { AdminService } from './admin.service.js';
import type { createAuditService } from './audit.service.js';
import type { createMetricsService } from './metrics.service.js';

const noStore = (res: Response) => res.setHeader('Cache-Control', 'no-store');
const param = (req: Request, name: string) => String(req.params[name]);

/** Thin HTTP mapping only (add-api-module step 3). */
export function adminController(
  admin: AdminService,
  audit: ReturnType<typeof createAuditService>,
  metrics: ReturnType<typeof createMetricsService>,
) {
  return {
    listDepartments: (async (_req, res) => {
      noStore(res);
      res.json({ items: await admin.listDepartments() });
    }) satisfies RequestHandler,
    createDepartment: (async (req, res) => {
      res.status(201).json(await admin.createDepartment(req.auth!, req.body as Parameters<AdminService['createDepartment']>[1]));
    }) satisfies RequestHandler,
    updateDepartment: (async (req, res) => {
      res.json(await admin.updateDepartment(req.auth!, param(req, 'departmentId'), req.body as Parameters<AdminService['updateDepartment']>[2]));
    }) satisfies RequestHandler,

    listOfficers: (async (req, res) => {
      noStore(res);
      res.json({ items: await admin.listOfficers(req.query as Parameters<AdminService['listOfficers']>[0]) });
    }) satisfies RequestHandler,
    createOfficer: (async (req, res) => {
      noStore(res); // the one-time temporary password must never be cached
      res.status(201).json(await admin.createOfficer(req.auth!, req.body as Parameters<AdminService['createOfficer']>[1]));
    }) satisfies RequestHandler,
    updateOfficer: (async (req, res) => {
      res.json(await admin.updateOfficer(req.auth!, param(req, 'userId'), req.body as Parameters<AdminService['updateOfficer']>[2]));
    }) satisfies RequestHandler,

    audit: (async (req, res) => {
      noStore(res);
      res.json(await audit.query(req.query as unknown as AuditQuery));
    }) satisfies RequestHandler,
    metrics: (async (req, res) => {
      noStore(res);
      res.json(await metrics.compute(req.query as unknown as MetricsQuery));
    }) satisfies RequestHandler,
  };
}
