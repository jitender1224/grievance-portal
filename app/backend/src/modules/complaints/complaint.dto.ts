import {
  OVERDUE_DAYS,
  OVERDUE_STATUSES,
  type ActorRole,
  type AttachmentDto,
  type ComplaintDto,
  type ComplaintEventDto,
  type ComplaintListItemDto,
  type ComplaintStatus,
  type EventType,
  type Role,
} from '@grievance/shared';
import type { AttachmentDoc } from '../attachments/attachment.model.js';
import type { ComplaintEventDoc } from '../complaint-events/complaint-event.model.js';
import type { ComplaintDoc } from './complaint.model.js';

const DAY_MS = 24 * 3_600_000;
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

/** Overdue threshold: a complaint is overdue when its clock started strictly before this instant. */
export const overdueBefore = (now: Date) => new Date(now.getTime() - OVERDUE_DAYS * DAY_MS);

/** Display-only overdue flag, computed at query time (ADR-0003, ADR-0005): strictly more than OVERDUE_DAYS. */
export function isOverdue(c: Pick<ComplaintDoc, 'status' | 'overdueClockAt'>, now: Date): boolean {
  return (
    OVERDUE_STATUSES.includes(c.status as ComplaintStatus) &&
    !!c.overdueClockAt &&
    c.overdueClockAt.getTime() < overdueBefore(now).getTime()
  );
}

/** Explicit response shapes (add-api-module step 6): no `_id`, `version`, `citizenId` or attachment internals. */
export function toListItemDto(c: ComplaintDoc, now: Date): ComplaintListItemDto {
  return {
    referenceId: c.referenceId,
    status: c.status as ComplaintStatus,
    categoryCode: c.categoryCode,
    title: c.title,
    departmentId: c.departmentId ? c.departmentId.toString() : null,
    isOverdue: isOverdue(c, now),
    attachmentCount: c.attachmentIds.length,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

/** Citizens never see officer ids (G17). */
export function toAttachmentDto(a: AttachmentDoc): AttachmentDto {
  return { id: a._id.toString(), originalName: a.originalName, mime: a.detectedMime, size: a.size };
}

export function toComplaintDto(c: ComplaintDoc, now: Date, viewer: Role, attachments: AttachmentDoc[] = []): ComplaintDto {
  return {
    ...toListItemDto(c, now),
    description: c.description,
    location: c.location,
    ...(viewer === 'CITIZEN' ? {} : { assignedOfficerId: c.assignedOfficerId ? c.assignedOfficerId.toString() : null }),
    pushbackCount: c.pushbackCount,
    resolvedAt: iso(c.resolvedAt),
    autoCloseAt: iso(c.autoCloseAt),
    attachments: attachments.map(toAttachmentDto),
  };
}

/** History entry (G17): citizens never see officer ids; nobody sees hashes. */
export function toEventDto(e: ComplaintEventDoc, notes: Map<string, string>, viewer: Role): ComplaintEventDto {
  return {
    seq: e.seq,
    type: e.type as EventType,
    fromStatus: (e.fromStatus ?? null) as ComplaintStatus | null,
    toStatus: (e.toStatus ?? null) as ComplaintStatus | null,
    actorRole: e.actorRole as ActorRole,
    ...(viewer === 'CITIZEN' ? {} : { actorId: e.actorId ? e.actorId.toString() : null }),
    reasonCode: e.reasonCode ?? null,
    note: e.noteId ? (notes.get(e.noteId.toHexString()) ?? null) : null,
    departmentId: e.metadata?.departmentId ? e.metadata.departmentId.toString() : null,
    fromDepartmentId: e.metadata?.fromDepartmentId ? e.metadata.fromDepartmentId.toString() : null,
    attachmentId: e.metadata?.attachmentId ? e.metadata.attachmentId.toString() : null,
    createdAt: e.createdAt.toISOString(),
  };
}
