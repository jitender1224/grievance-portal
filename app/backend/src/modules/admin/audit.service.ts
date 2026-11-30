import mongoose from 'mongoose';
import type { AuditQuery } from '@grievance/shared';
import { Errors } from '../../lib/errors.js';
import { complaintEventRepository } from '../complaint-events/complaint-event.repository.js';
import { complaintRepository } from '../complaints/complaint.repository.js';
import { adminEventRepository } from './admin-event.repository.js';

interface Cursor {
  createdAt: Date;
  id: mongoose.Types.ObjectId;
}

const encode = (createdAt: Date, id: mongoose.Types.ObjectId) =>
  Buffer.from(JSON.stringify({ t: createdAt.toISOString(), i: id.toHexString() })).toString('base64url');

function decode(raw: string): Cursor {
  try {
    const v = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as { t?: unknown; i?: unknown };
    const createdAt = new Date(typeof v.t === 'string' ? v.t : NaN);
    if (Number.isNaN(createdAt.getTime()) || typeof v.i !== 'string' || !/^[a-f0-9]{24}$/.test(v.i)) throw new Error('bad');
    return { createdAt, id: new mongoose.Types.ObjectId(v.i) };
  } catch {
    throw Errors.validation([{ path: 'cursor', issue: 'INVALID_CURSOR' }]);
  }
}

const str = (v: unknown) => (v ? String(v) : null);

/**
 * System audit trail for admins (plan 03 H12). IDs and codes only: complaint notes stay on the complaint history, and
 * hashes are never returned.
 */
export function createAuditService() {
  return {
    async query(q: AuditQuery): Promise<{ items: Record<string, unknown>[]; nextCursor: string | null }> {
      const before = q.cursor ? decode(q.cursor) : undefined;
      const limit = q.limit + 1;

      if (q.source === 'admin') {
        if (q.referenceId) throw Errors.validation([{ path: 'referenceId', issue: 'COMPLAINT_SOURCE_ONLY' }]);
        const rows = await adminEventRepository.findPage({ from: q.from, to: q.to, actorId: q.actorId, action: q.type, before, limit });
        const page = rows.slice(0, q.limit);
        return {
          items: page.map((e) => ({
            source: 'admin',
            id: e._id.toString(),
            seq: e.seq,
            action: e.action,
            actorId: e.actorId.toString(),
            actorRole: e.actorRole,
            targetType: e.targetType,
            targetId: e.targetId.toString(),
            changes: { ...e.changes, ...(e.changes.departmentId ? { departmentId: e.changes.departmentId.toString() } : {}) },
            createdAt: e.createdAt.toISOString(),
          })),
          nextCursor: rows.length > q.limit ? encode(page.at(-1)!.createdAt, page.at(-1)!._id) : null,
        };
      }

      let complaintId: mongoose.Types.ObjectId | undefined;
      if (q.referenceId) {
        const found = await complaintRepository.findIdByReference(q.referenceId);
        if (!found) return { items: [], nextCursor: null };
        complaintId = found._id;
      }
      const rows = await complaintEventRepository.findPage({ from: q.from, to: q.to, actorId: q.actorId, type: q.type, complaintId, before, limit });
      const page = rows.slice(0, q.limit);
      const refs = new Map((await complaintRepository.findReferenceIds([...new Set(page.map((e) => e.complaintId.toHexString()))].map((h) => new mongoose.Types.ObjectId(h)))).map((c) => [c._id.toHexString(), c.referenceId]));
      return {
        items: page.map((e) => ({
          source: 'complaint',
          id: e._id.toString(),
          referenceId: refs.get(e.complaintId.toHexString()) ?? null,
          seq: e.seq,
          type: e.type,
          fromStatus: e.fromStatus ?? null,
          toStatus: e.toStatus ?? null,
          actorRole: e.actorRole,
          actorId: str(e.actorId),
          reasonCode: e.reasonCode ?? null,
          departmentId: str(e.metadata?.departmentId),
          fromDepartmentId: str(e.metadata?.fromDepartmentId),
          attachmentId: str(e.metadata?.attachmentId),
          hasNote: Boolean(e.noteId),
          createdAt: e.createdAt.toISOString(),
        })),
        nextCursor: rows.length > q.limit ? encode(page.at(-1)!.createdAt, page.at(-1)!._id) : null,
      };
    },
  };
}
