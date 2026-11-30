import { z } from 'zod';
import { REFERENCE_ID_PATTERN } from '../lib/reference-id.js';

/** DESIGN.md section 1. */
export const COMPLAINT_STATUSES = [
  'SUBMITTED',
  'ASSIGNED',
  'IN_PROGRESS',
  'RESOLVED',
  'CLOSED',
  'REOPENED',
  'REJECTED',
  'WITHDRAWN',
] as const;
export type ComplaintStatus = (typeof COMPLAINT_STATUSES)[number];
export const TERMINAL_STATUSES: readonly ComplaintStatus[] = ['CLOSED', 'REJECTED', 'WITHDRAWN'];
/** Statuses in which the display-only overdue flag can be set (ADR-0003, ADR-0005). */
export const OVERDUE_STATUSES: readonly ComplaintStatus[] = ['ASSIGNED', 'IN_PROGRESS', 'REOPENED'];

/** DESIGN.md section 3. This slice writes CREATED, STATUS_CHANGED and PUSHBACK. */
export const EVENT_TYPES = [
  'CREATED',
  'STATUS_CHANGED',
  'PUSHBACK',
  'REASSIGNED',
  'TRANSFER_REQUESTED',
  'COMMENT',
  'ATTACHMENT_ADDED',
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export const ACTOR_ROLES = ['CITIZEN', 'OFFICER', 'ADMIN', 'SYSTEM'] as const;
export type ActorRole = (typeof ACTOR_ROLES)[number];

export const REJECT_REASON_CODES = ['DUPLICATE', 'NOT_A_GRIEVANCE', 'OUT_OF_JURISDICTION'] as const;
export type RejectReasonCode = (typeof REJECT_REASON_CODES)[number];
/** Admin reassignment reasons (plan 03 H10). RELEASE_OFFICER is the only one allowed to the same department. */
export const REASSIGN_REASON_CODES = ['WRONG_DEPARTMENT', 'RELEASE_OFFICER', 'TRANSFER_REQUEST', 'OTHER'] as const;
export type ReassignReasonCode = (typeof REASSIGN_REASON_CODES)[number];
/** Reason codes the system writes on its own events. */
export const SYSTEM_REASON_CODES = ['AUTO_CLOSED'] as const;
export const EVENT_REASON_CODES = [...REJECT_REASON_CODES, ...REASSIGN_REASON_CODES, ...SYSTEM_REASON_CODES] as const;
export type EventReasonCode = (typeof EVENT_REASON_CODES)[number];

export const NOTE_MIN_LENGTH = 10;
export const NOTE_MAX_LENGTH = 1000;

/** Trimmed, NFC-normalised free text with length bounds (G16). */
const text = (min: number, max: number) => z.string().trim().normalize('NFC').min(min).max(max);

export const noteSchema = text(NOTE_MIN_LENGTH, NOTE_MAX_LENGTH);
export const categoryCodeSchema = z.string().regex(/^[A-Z][A-Z0-9_]{1,31}$/);
export const objectIdSchema = z.string().regex(/^[a-f0-9]{24}$/);

/** Citizen submission (P2: only what is needed to understand and act on the grievance). */
export const createComplaintSchema = z.strictObject({
  categoryCode: categoryCodeSchema,
  title: text(5, 120),
  description: text(20, 4000),
  location: text(3, 120),
});
export type CreateComplaintInput = z.infer<typeof createComplaintSchema>;

/** One strict body per action (G3, G9). A note is mandatory on every officer action and on pushback. */
export const actionSchemas = {
  start: z.strictObject({ note: noteSchema }),
  resolve: z.strictObject({ note: noteSchema }),
  reject: z.strictObject({ note: noteSchema, reasonCode: z.enum(REJECT_REASON_CODES) }),
  withdraw: z.strictObject({ note: noteSchema.optional() }),
  confirm: z.strictObject({}),
  pushback: z.strictObject({ note: noteSchema }),
  assign: z.strictObject({ departmentId: objectIdSchema, note: noteSchema.optional() }),
  reassign: z.strictObject({ toDepartmentId: objectIdSchema, reasonCode: z.enum(REASSIGN_REASON_CODES), note: noteSchema }),
} as const;
export type ComplaintAction = keyof typeof actionSchemas;
export type ActionInput<A extends ComplaintAction> = z.infer<(typeof actionSchemas)[A]>;

export const referenceIdParamsSchema = z.strictObject({
  referenceId: z.string().regex(REFERENCE_ID_PATTERN),
});

export const attachmentParamsSchema = z.strictObject({
  referenceId: z.string().regex(REFERENCE_ID_PATTERN),
  attachmentId: objectIdSchema,
});

const statusList = z
  .union([z.enum(COMPLAINT_STATUSES), z.array(z.enum(COMPLAINT_STATUSES)).min(1).max(COMPLAINT_STATUSES.length)])
  .transform((v) => (Array.isArray(v) ? [...new Set(v)] : [v]));
const boolParam = z.enum(['true', 'false']).transform((v) => v === 'true');

/** List filters (G11). `departmentId` and `unrouted` are admin-only; the service enforces that. */
export const listComplaintsQuerySchema = z.strictObject({
  status: statusList.optional(),
  overdue: boolParam.optional(),
  categoryCode: categoryCodeSchema.optional(),
  departmentId: objectIdSchema.optional(),
  unrouted: z.literal('true').transform(() => true).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().max(200).regex(/^[A-Za-z0-9_-]+$/).optional(),
});
export type ListComplaintsQuery = z.infer<typeof listComplaintsQuerySchema>;

export interface ComplaintListItemDto {
  referenceId: string;
  status: ComplaintStatus;
  categoryCode: string;
  title: string;
  departmentId: string | null;
  isOverdue: boolean;
  attachmentCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AttachmentDto {
  id: string;
  /** Sanitised display name only; the stored file has a server-generated UUID name (F3). */
  originalName: string;
  mime: string;
  size: number;
}

export interface ComplaintDto extends ComplaintListItemDto {
  description: string;
  location: string;
  /** Staff only (G17). */
  assignedOfficerId?: string | null;
  pushbackCount: number;
  resolvedAt: string | null;
  autoCloseAt: string | null;
  attachments: AttachmentDto[];
}

export interface ComplaintEventDto {
  seq: number;
  type: EventType;
  fromStatus: ComplaintStatus | null;
  toStatus: ComplaintStatus | null;
  actorRole: ActorRole;
  /** Staff only (G17). */
  actorId?: string | null;
  reasonCode: string | null;
  note: string | null;
  departmentId: string | null;
  fromDepartmentId: string | null;
  attachmentId: string | null;
  createdAt: string;
}
