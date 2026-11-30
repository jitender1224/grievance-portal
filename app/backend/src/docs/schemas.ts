import { z } from 'zod';
import {
  ACTOR_ROLES,
  ADMIN_ACTIONS,
  ADMIN_TARGET_TYPES,
  COMPLAINT_STATUSES,
  EVENT_TYPES,
  LANGUAGES,
  ROLES,
} from '@grievance/shared';

/**
 * Response schemas for the API docs (plan 05 K2). They are strict on purpose: `api-docs.test.ts` parses real responses
 * with them, so an undocumented field (or a leaked internal one) fails the build instead of drifting silently.
 */
const iso = z.string().describe('ISO 8601 timestamp');
const id = z.string().regex(/^[a-f0-9]{24}$/).describe('Object id');
const ref = z.string().regex(/^GRV-\d{4}-\d{7}-\d$/).describe('Reference ID GRV-YYYY-NNNNNNN-C');
const status = z.enum(COMPLAINT_STATUSES);
const localized = z.strictObject({ en: z.string(), hi: z.string() });

export const ErrorResponse = z
  .strictObject({
    error: z.strictObject({
      code: z.string().describe('Stable error code, e.g. VALIDATION_FAILED, INVALID_TRANSITION'),
      message: z.string().describe('Generic, localised message (Accept-Language: en | hi)'),
      requestId: z.string(),
      fields: z.array(z.strictObject({ path: z.string(), issue: z.string() })).optional(),
    }),
  })
  .meta({ id: 'ErrorResponse' });

export const StatusResponse = (value: string) => z.strictObject({ status: z.literal(value) });
export const HealthResponse = z.strictObject({ status: z.literal('ok') });
export const CsrfResponse = z.strictObject({ csrfToken: z.string() });
export const DevOtpResponse = z.strictObject({ code: z.string().regex(/^\d{6}$/), purpose: z.enum(['VERIFY_MOBILE', 'RESET_PASSWORD']) });

export const User = z
  .strictObject({
    id,
    name: z.string(),
    role: z.enum(ROLES),
    mobileMasked: z.string().describe('Last 4 digits only, e.g. XXXXXX1001'),
    preferredLanguage: z.enum(LANGUAGES),
    departmentId: id.nullable(),
    mustChangePassword: z.boolean(),
  })
  .meta({ id: 'User' });
export const UserResponse = z.strictObject({ user: User });

export const Category = z.strictObject({ code: z.string(), name: localized }).meta({ id: 'Category' });
export const CategoryList = z.strictObject({ items: z.array(Category) });

const listItemShape = {
  referenceId: ref,
  status,
  categoryCode: z.string(),
  title: z.string(),
  departmentId: id.nullable(),
  isOverdue: z.boolean().describe('Display-only: not resolved within OVERDUE_DAYS of entering ASSIGNED'),
  attachmentCount: z.number().int(),
  createdAt: iso,
  updatedAt: iso,
};
export const ComplaintListItem = z.strictObject(listItemShape).meta({ id: 'ComplaintListItem' });
export const ComplaintPage = z.strictObject({ items: z.array(ComplaintListItem), nextCursor: z.string().nullable() });
export const Attachment = z
  .strictObject({ id, originalName: z.string(), mime: z.enum(['application/pdf', 'image/jpeg', 'image/png']), size: z.number().int() })
  .meta({ id: 'Attachment' });
export const Complaint = z
  .strictObject({
    ...listItemShape,
    description: z.string(),
    location: z.string(),
    assignedOfficerId: id.nullable().optional().describe('Staff only; never sent to citizens'),
    pushbackCount: z.number().int(),
    resolvedAt: iso.nullable(),
    autoCloseAt: iso.nullable(),
    attachments: z.array(Attachment),
  })
  .meta({ id: 'Complaint' });
export const CreatedComplaint = z.strictObject({ referenceId: ref, status, createdAt: iso });
export const ComplaintEvent = z
  .strictObject({
    seq: z.number().int(),
    type: z.enum(EVENT_TYPES),
    fromStatus: status.nullable(),
    toStatus: status.nullable(),
    actorRole: z.enum(ACTOR_ROLES),
    actorId: id.nullable().optional().describe('Staff only; never sent to citizens'),
    reasonCode: z.string().nullable(),
    note: z.string().nullable(),
    departmentId: id.nullable(),
    fromDepartmentId: id.nullable(),
    attachmentId: id.nullable(),
    createdAt: iso,
  })
  .meta({ id: 'ComplaintEvent' });
export const ComplaintEventList = z.strictObject({ items: z.array(ComplaintEvent) });

export const Department = z.strictObject({ id, code: z.string(), name: localized, active: z.boolean() }).meta({ id: 'Department' });
export const DepartmentList = z.strictObject({ items: z.array(Department) });
export const Officer = z
  .strictObject({ id, name: z.string(), mobileMasked: z.string(), departmentId: id.nullable(), active: z.boolean(), mustChangePassword: z.boolean() })
  .meta({ id: 'Officer' });
export const OfficerList = z.strictObject({ items: z.array(Officer) });
export const CreatedOfficer = z.strictObject({
  officer: Officer,
  temporaryPassword: z.string().describe('Shown once; the officer must change it at first login'),
});

const complaintAuditItem = z.strictObject({
  source: z.literal('complaint'),
  id,
  referenceId: ref.nullable(),
  seq: z.number().int(),
  type: z.enum(EVENT_TYPES),
  fromStatus: status.nullable(),
  toStatus: status.nullable(),
  actorRole: z.enum(ACTOR_ROLES),
  actorId: id.nullable(),
  reasonCode: z.string().nullable(),
  departmentId: id.nullable(),
  fromDepartmentId: id.nullable(),
  attachmentId: id.nullable(),
  hasNote: z.boolean().describe('Note text is never included in the audit trail'),
  createdAt: iso,
});
const adminAuditItem = z.strictObject({
  source: z.literal('admin'),
  id,
  seq: z.number().int(),
  action: z.enum(ADMIN_ACTIONS),
  actorId: id,
  actorRole: z.literal('ADMIN'),
  targetType: z.enum(ADMIN_TARGET_TYPES),
  targetId: id,
  changes: z.strictObject({
    code: z.string().optional(),
    nameEn: z.string().optional(),
    nameHi: z.string().optional(),
    active: z.boolean().optional(),
    departmentId: id.optional(),
  }),
  createdAt: iso,
});
export const AuditPage = z.strictObject({ items: z.array(z.union([complaintAuditItem, adminAuditItem])), nextCursor: z.string().nullable() });

const duration = z.strictObject({ n: z.number().int(), median: z.number().nullable(), p90: z.number().nullable() });
export const Metrics = z.strictObject({
  from: iso,
  to: iso,
  generatedAt: iso,
  departments: z.array(
    z.strictObject({
      departmentId: id.nullable(),
      code: z.string(),
      name: localized.nullable(),
      counts: z.strictObject({ total: z.number().int(), open: z.number().int(), overdue: z.number().int(), byStatus: z.record(status, z.number().int()) }),
      reopenRate: z.number().nullable(),
      pickupHours: duration,
      workHours: duration,
      endToEndHours: duration,
    }),
  ),
});
