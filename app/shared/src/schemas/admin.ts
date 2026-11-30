import { z } from 'zod';
import { mobileSchema } from './auth.js';
import { EVENT_TYPES, objectIdSchema } from './complaint.js';

/** Admin console (plan 03 H8-H13, ADR-0006). */
export const departmentCodeSchema = z.string().regex(/^[A-Z][A-Z0-9_]{1,31}$/);
const localizedName = z.strictObject({ en: z.string().trim().normalize('NFC').min(2).max(100), hi: z.string().trim().normalize('NFC').min(2).max(100) });

export const createDepartmentSchema = z.strictObject({ code: departmentCodeSchema, name: localizedName });
export const updateDepartmentSchema = z
  .strictObject({ name: localizedName.optional(), active: z.boolean().optional() })
  .refine((v) => v.name !== undefined || v.active !== undefined, { message: 'NOTHING_TO_UPDATE' });
export const departmentParamsSchema = z.strictObject({ departmentId: objectIdSchema });

export const createOfficerSchema = z.strictObject({
  name: z.string().trim().normalize('NFC').min(2).max(100),
  mobile: mobileSchema,
  departmentId: objectIdSchema,
});
export const updateOfficerSchema = z
  .strictObject({ departmentId: objectIdSchema.optional(), active: z.boolean().optional() })
  .refine((v) => v.departmentId !== undefined || v.active !== undefined, { message: 'NOTHING_TO_UPDATE' });
export const officerParamsSchema = z.strictObject({ userId: objectIdSchema });
export const listOfficersQuerySchema = z.strictObject({
  departmentId: objectIdSchema.optional(),
  active: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
});

export const ADMIN_ACTIONS = ['DEPARTMENT_CREATED', 'DEPARTMENT_UPDATED', 'OFFICER_CREATED', 'OFFICER_UPDATED'] as const;
export type AdminAction = (typeof ADMIN_ACTIONS)[number];
export const ADMIN_TARGET_TYPES = ['DEPARTMENT', 'OFFICER'] as const;

const isoDate = z.iso.datetime().transform((v) => new Date(v));

export const auditQuerySchema = z.strictObject({
  source: z.enum(['complaint', 'admin']).default('complaint'),
  from: isoDate.optional(),
  to: isoDate.optional(),
  actorId: objectIdSchema.optional(),
  referenceId: z.string().regex(/^GRV-\d{4}-\d{7}-\d$/).optional(),
  type: z.enum([...EVENT_TYPES, ...ADMIN_ACTIONS]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().max(200).regex(/^[A-Za-z0-9_-]+$/).optional(),
});
export type AuditQuery = z.infer<typeof auditQuerySchema>;

export const metricsQuerySchema = z
  .strictObject({ from: isoDate.optional(), to: isoDate.optional(), departmentId: objectIdSchema.optional() })
  .refine((v) => !v.from || !v.to || v.from < v.to, { message: 'FROM_AFTER_TO' });
export type MetricsQuery = z.infer<typeof metricsQuerySchema>;

export interface DepartmentAdminDto {
  id: string;
  code: string;
  name: { en: string; hi: string };
  active: boolean;
}

export interface OfficerDto {
  id: string;
  name: string;
  mobileMasked: string;
  departmentId: string | null;
  active: boolean;
  mustChangePassword: boolean;
}

export interface DurationStats {
  n: number;
  median: number | null;
  p90: number | null;
}
