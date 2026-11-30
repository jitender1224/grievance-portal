import mongoose from 'mongoose';
import {
  AUTO_CLOSE_DAYS,
  MAX_PUSHBACKS,
  OVERDUE_STATUSES,
  findTransition,
  isValidReferenceId,
  type ActionInput,
  type ComplaintAction,
  type ComplaintDto,
  type ComplaintEventDto,
  type ComplaintListItemDto,
  type ComplaintStatus,
  type CreateComplaintInput,
  type EventReasonCode,
  type EventType,
  type ListComplaintsQuery,
} from '@grievance/shared';
import type { AppDeps } from '../../app.js';
import { Errors } from '../../lib/errors.js';
import { inTransaction } from '../../lib/transaction.js';
import type { AuthContext } from '../auth/token.service.js';
import { scopeFilter } from '../../middleware/auth.js';
import { createCatalogService } from '../catalog/catalog.service.js';
import { complaintEventRepository } from '../complaint-events/complaint-event.repository.js';
import { overdueBefore, toComplaintDto, toEventDto, toListItemDto } from './complaint.dto.js';
import type { ComplaintDoc } from './complaint.model.js';
import { complaintRepository } from './complaint.repository.js';
import { nextReferenceId } from './reference-id.service.js';

const DAY_MS = 24 * 3_600_000;
const AUTO_CLOSE_BATCH = 200;

type ActorAction = Exclude<ComplaintAction, 'assign'>;

interface Cursor {
  createdAt: Date;
  id: mongoose.Types.ObjectId;
}

function encodeCursor(c: ComplaintDoc): string {
  return Buffer.from(JSON.stringify({ t: c.createdAt.toISOString(), i: c._id.toHexString() })).toString('base64url');
}

function decodeCursor(raw: string): Cursor {
  try {
    const v = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as { t?: unknown; i?: unknown };
    const createdAt = typeof v.t === 'string' ? new Date(v.t) : new Date(NaN);
    if (Number.isNaN(createdAt.getTime()) || typeof v.i !== 'string' || !/^[a-f0-9]{24}$/.test(v.i)) throw new Error('bad');
    return { createdAt, id: new mongoose.Types.ObjectId(v.i) };
  } catch {
    throw Errors.validation([{ path: 'cursor', issue: 'INVALID_CURSOR' }]);
  }
}

/**
 * Complaint lifecycle (DESIGN.md sections 1-4). Every state change is one transaction:
 * optional note insert + conditional complaint update (status + version) + hash-chained event append.
 */
export function createComplaintService(deps: AppDeps) {
  const catalog = createCatalogService();
  const now = () => deps.clock.now();
  const log = deps.logger;
  const oid = (id: string) => new mongoose.Types.ObjectId(id);

  /** Scoped load (C1, C2): out-of-scope and wrong-check-digit references are both plain 404s. */
  async function load(auth: AuthContext, referenceId: string): Promise<ComplaintDoc> {
    if (!isValidReferenceId(referenceId)) throw Errors.notFound();
    const complaint = await complaintRepository.findScoped(referenceId, scopeFilter(auth));
    if (!complaint) throw Errors.notFound();
    return complaint;
  }

  /** Shared write path for every non-system transition. */
  async function commit(args: {
    complaint: ComplaintDoc;
    to: ComplaintStatus;
    eventType: EventType;
    actorId: mongoose.Types.ObjectId | null;
    actorRole: 'CITIZEN' | 'OFFICER' | 'ADMIN' | 'SYSTEM';
    set: Record<string, unknown>;
    inc?: Record<string, number>;
    extraMatch?: Record<string, unknown>;
    note?: string;
    reasonCode?: EventReasonCode | null;
    departmentId?: mongoose.Types.ObjectId | null;
    at: Date;
  }): Promise<ComplaintDoc | null> {
    const { complaint: c, at } = args;
    return inTransaction(async (session) => {
      const updated = await complaintRepository.applyTransition(
        { id: c._id, from: c.status as ComplaintStatus, version: c.version, extra: args.extraMatch },
        { set: { ...args.set, status: args.to, updatedAt: at }, inc: args.inc },
        session,
      );
      if (!updated) return null;
      const note =
        args.note && args.actorId
          ? await complaintEventRepository.appendNote({ complaintId: c._id, authorId: args.actorId, text: args.note, createdAt: at }, session)
          : null;
      await complaintEventRepository.append(
        {
          complaintId: c._id,
          type: args.eventType,
          fromStatus: c.status as ComplaintStatus,
          toStatus: args.to,
          actorId: args.actorId,
          actorRole: args.actorRole,
          reasonCode: args.reasonCode ?? null,
          note,
          departmentId: args.departmentId ?? null,
          createdAt: at,
        },
        session,
      );
      return updated;
    });
  }

  return {
    async create(auth: AuthContext, input: CreateComplaintInput): Promise<{ referenceId: string; status: ComplaintStatus; createdAt: string }> {
      const routing = await catalog.route(input.categoryCode);
      // Counter outside the transaction (DESIGN.md section 4): a failed insert leaves a gap, never a duplicate.
      const referenceId = await nextReferenceId(deps.clock);
      const at = now();
      const citizenId = oid(auth.userId);
      const routed = routing.departmentId !== null;
      const created = await inTransaction(async (session) => {
        const complaint = await complaintRepository.create(
          {
            referenceId,
            citizenId,
            departmentId: routing.departmentId,
            categoryCode: input.categoryCode,
            title: input.title,
            description: input.description,
            location: input.location,
            status: routed ? 'ASSIGNED' : 'SUBMITTED',
            assignedOfficerId: null,
            pushbackCount: 0,
            resolvedAt: null,
            autoCloseAt: null,
            overdueClockAt: routed ? at : null,
            createdAt: at,
            updatedAt: at,
          },
          session,
        );
        await complaintEventRepository.append(
          { complaintId: complaint._id, type: 'CREATED', fromStatus: null, toStatus: 'SUBMITTED', actorId: citizenId, actorRole: 'CITIZEN', createdAt: at },
          session,
        );
        if (routed) {
          if (!findTransition('route', 'SUBMITTED', 'SYSTEM')) throw new Error('routing transition missing from table');
          await complaintEventRepository.append(
            {
              complaintId: complaint._id,
              type: 'STATUS_CHANGED',
              fromStatus: 'SUBMITTED',
              toStatus: 'ASSIGNED',
              actorId: null,
              actorRole: 'SYSTEM',
              departmentId: routing.departmentId,
              createdAt: at,
            },
            session,
          );
        }
        return complaint;
      });
      // Reference id only - never complaint text (P4, G16).
      log.info({ event: 'complaint_created', referenceId, routed }, 'complaint created');
      return { referenceId, status: created.status as ComplaintStatus, createdAt: created.createdAt.toISOString() };
    },

    async get(auth: AuthContext, referenceId: string): Promise<ComplaintDto> {
      return toComplaintDto(await load(auth, referenceId), now(), auth.role);
    },

    async list(auth: AuthContext, q: ListComplaintsQuery): Promise<{ items: ComplaintListItemDto[]; nextCursor: string | null }> {
      if (auth.role !== 'ADMIN' && (q.departmentId !== undefined || q.unrouted !== undefined)) {
        throw Errors.validation([{ path: q.departmentId !== undefined ? 'departmentId' : 'unrouted', issue: 'ADMIN_ONLY' }]);
      }
      const t = now();
      const docs = await complaintRepository.list(scopeFilter(auth), {
        statuses: q.status,
        categoryCode: q.categoryCode,
        departmentId: q.departmentId,
        unrouted: q.unrouted,
        overdue: q.overdue === undefined ? undefined : { value: q.overdue, before: overdueBefore(t), statuses: OVERDUE_STATUSES },
        cursor: q.cursor ? decodeCursor(q.cursor) : undefined,
        limit: q.limit + 1,
      });
      const page = docs.slice(0, q.limit);
      return {
        items: page.map((c) => toListItemDto(c, t)),
        nextCursor: docs.length > q.limit ? encodeCursor(page.at(-1)!) : null,
      };
    },

    async events(auth: AuthContext, referenceId: string): Promise<ComplaintEventDto[]> {
      const complaint = await load(auth, referenceId);
      const events = await complaintEventRepository.findByComplaint(complaint._id);
      const noteIds = events.flatMap((e) => (e.noteId ? [e.noteId] : []));
      const notes = new Map((await complaintEventRepository.findNotesByIds(noteIds)).map((n) => [n._id.toHexString(), n.text]));
      return events.map((e) => toEventDto(e, notes, auth.role));
    },

    /** Citizen and officer actions (G3, G9, G10). The role itself was already checked by the route. */
    async act<A extends ActorAction>(auth: AuthContext, referenceId: string, action: A, input: ActionInput<A>): Promise<ComplaintDto> {
      const c = await load(auth, referenceId);
      const from = c.status as ComplaintStatus;
      const role = auth.role;
      const transition = findTransition(action, from, role);
      if (!transition) throw Errors.invalidTransition();
      const at = now();
      const actorId = oid(auth.userId);
      const body = input as { note?: string; reasonCode?: EventReasonCode };

      // Once picked up, only the assigned officer resolves or rejects (G10).
      if (from === 'IN_PROGRESS' && (action === 'resolve' || action === 'reject') && c.assignedOfficerId?.toString() !== auth.userId) {
        throw Errors.forbidden();
      }

      let set: Record<string, unknown> = {};
      let inc: Record<string, number> | undefined;
      let extraMatch: Record<string, unknown> | undefined;
      let eventType: EventType = 'STATUS_CHANGED';
      switch (action) {
        case 'start':
          set = { assignedOfficerId: actorId };
          break;
        case 'resolve':
          set = { resolvedAt: at, autoCloseAt: new Date(at.getTime() + AUTO_CLOSE_DAYS * DAY_MS) };
          break;
        case 'pushback':
          if (c.pushbackCount >= MAX_PUSHBACKS) throw Errors.pushbackLimitReached();
          if (!c.autoCloseAt || at.getTime() >= c.autoCloseAt.getTime()) throw Errors.pushbackWindowClosed();
          set = { autoCloseAt: null, overdueClockAt: at };
          inc = { pushbackCount: 1 };
          extraMatch = { pushbackCount: c.pushbackCount };
          eventType = 'PUSHBACK';
          break;
        default:
          break;
      }

      const updated = await commit({
        complaint: c,
        to: transition.to,
        eventType,
        actorId,
        actorRole: role,
        set,
        inc,
        extraMatch,
        note: body.note,
        reasonCode: action === 'reject' ? (body.reasonCode ?? null) : null,
        at,
      });
      if (!updated) throw Errors.conflict();
      log.info({ event: 'complaint_transition', referenceId, action, from, to: transition.to, actorRole: role }, 'complaint status changed');
      return toComplaintDto(updated, at, role);
    },

    /** Admin manual routing from the Unrouted queue (G6). */
    async assign(auth: AuthContext, referenceId: string, input: ActionInput<'assign'>): Promise<ComplaintDto> {
      const departmentId = await catalog.requireActiveDepartment(input.departmentId);
      const c = await load(auth, referenceId);
      const transition = findTransition('assign', c.status as ComplaintStatus, auth.role);
      if (!transition) throw Errors.invalidTransition();
      const at = now();
      const updated = await commit({
        complaint: c,
        to: transition.to,
        eventType: 'STATUS_CHANGED',
        actorId: oid(auth.userId),
        actorRole: 'ADMIN',
        set: { departmentId, overdueClockAt: at, assignedOfficerId: null },
        note: input.note,
        departmentId,
        at,
      });
      if (!updated) throw Errors.conflict();
      log.info({ event: 'complaint_assigned', referenceId, departmentId: departmentId.toString() }, 'complaint assigned by admin');
      return toComplaintDto(updated, at, auth.role);
    },

    /**
     * Auto-close job body (DESIGN.md section 2, G7). Each complaint is its own transaction with a conditional update,
     * so a citizen confirm or pushback racing the job lets exactly one side win. Returns how many it closed.
     */
    async closeDue(at: Date): Promise<number> {
      const due = await complaintRepository.findDueForAutoClose(at, AUTO_CLOSE_BATCH);
      let closed = 0;
      for (const { _id } of due) {
        const c = await complaintRepository.findById(_id);
        if (!c) continue;
        const transition = findTransition('autoClose', c.status as ComplaintStatus, 'SYSTEM');
        if (!transition) continue;
        const updated = await commit({
          complaint: c,
          to: transition.to,
          eventType: 'STATUS_CHANGED',
          actorId: null,
          actorRole: 'SYSTEM',
          set: {},
          extraMatch: complaintRepository.dueAt(at),
          reasonCode: 'AUTO_CLOSED',
          at,
        });
        if (updated) {
          closed += 1;
          log.info({ event: 'complaint_auto_closed', referenceId: c.referenceId }, 'complaint auto-closed');
        }
      }
      return closed;
    },
  };
}

export type ComplaintService = ReturnType<typeof createComplaintService>;
