import mongoose, { type ClientSession } from 'mongoose';
import type { ComplaintStatus } from '@grievance/shared';
import { ComplaintModel, type ComplaintDoc } from './complaint.model.js';

const { trusted } = mongoose;

/** Ownership / department scope from the verified session (C1, C2) - always merged into the query. */
export interface ComplaintScope {
  citizenId?: string;
  departmentId?: string;
}

export interface ComplaintListFilter {
  statuses?: ComplaintStatus[];
  categoryCode?: string;
  departmentId?: string;
  unrouted?: boolean;
  overdue?: { value: boolean; before: Date; statuses: readonly ComplaintStatus[] };
  cursor?: { createdAt: Date; id: mongoose.Types.ObjectId };
  limit: number;
}

export type NewComplaint = Omit<ComplaintDoc, '_id' | 'version' | 'reassignmentCount' | 'attachmentIds'>;

function scoped(scope: ComplaintScope): Record<string, unknown> {
  const filter: Record<string, unknown> = {};
  if (scope.citizenId) filter.citizenId = new mongoose.Types.ObjectId(scope.citizenId);
  if (scope.departmentId) filter.departmentId = new mongoose.Types.ObjectId(scope.departmentId);
  return filter;
}

/** All complaint persistence (add-api-module step 5). Typed values only; scope is applied in every read query. */
export const complaintRepository = {
  async create(input: NewComplaint, session: ClientSession): Promise<ComplaintDoc> {
    const [doc] = await ComplaintModel.create([{ ...input, version: 0 }], { session });
    return doc!.toObject() as ComplaintDoc;
  },

  findScoped(referenceId: string, scope: ComplaintScope): Promise<ComplaintDoc | null> {
    return ComplaintModel.findOne({ referenceId, ...scoped(scope) }).lean<ComplaintDoc>().exec();
  },

  findById(id: mongoose.Types.ObjectId): Promise<ComplaintDoc | null> {
    return ComplaintModel.findById(id).lean<ComplaintDoc>().exec();
  },

  list(scope: ComplaintScope, f: ComplaintListFilter): Promise<ComplaintDoc[]> {
    const and: Record<string, unknown>[] = [scoped(scope)];
    if (f.statuses) and.push({ status: trusted({ $in: f.statuses }) });
    if (f.categoryCode) and.push({ categoryCode: f.categoryCode });
    if (f.departmentId) and.push({ departmentId: new mongoose.Types.ObjectId(f.departmentId) });
    if (f.unrouted) and.push({ departmentId: null, status: 'SUBMITTED' });
    if (f.overdue) {
      const overdue = { status: trusted({ $in: f.overdue.statuses }), overdueClockAt: trusted({ $lt: f.overdue.before }) };
      and.push(f.overdue.value ? overdue : { $nor: [overdue] });
    }
    if (f.cursor) {
      and.push({
        $or: [
          { createdAt: trusted({ $lt: f.cursor.createdAt }) },
          { createdAt: f.cursor.createdAt, _id: trusted({ $lt: f.cursor.id }) },
        ],
      });
    }
    // sanitizeFilter (S2) stays on: every operator object built here is individually marked trusted.
    return ComplaintModel.find({ $and: and })
      .sort({ createdAt: -1, _id: -1 })
      .limit(f.limit)
      .lean<ComplaintDoc[]>()
      .exec();
  },

  /** Guard for the auto-close update: still due at `now`. */
  dueAt(now: Date): Record<string, unknown> {
    return { autoCloseAt: trusted({ $lte: now }) };
  },

  /**
   * Conditional state change: matches only if nobody changed the complaint since it was read (`version`) and it is
   * still in `from` (plus any extra guard). Returns null when another writer won.
   */
  applyTransition(
    match: { id: mongoose.Types.ObjectId; from: ComplaintStatus; version: number; extra?: Record<string, unknown> },
    update: { set: Record<string, unknown>; inc?: Record<string, number> },
    session: ClientSession,
  ): Promise<ComplaintDoc | null> {
    return ComplaintModel.findOneAndUpdate(
      { _id: match.id, status: match.from, version: match.version, ...(match.extra ?? {}) },
      { $set: update.set, $inc: { version: 1, ...(update.inc ?? {}) } },
      { session, returnDocument: 'after', runValidators: true },
    )
      .lean<ComplaintDoc>()
      .exec();
  },

  findDueForAutoClose(now: Date, limit: number): Promise<{ _id: mongoose.Types.ObjectId; version: number }[]> {
    return ComplaintModel.find({ status: 'RESOLVED', autoCloseAt: trusted({ $lte: now }) }, { _id: 1, version: 1 })
      .sort({ autoCloseAt: 1 })
      .limit(limit)
      .lean<{ _id: mongoose.Types.ObjectId; version: number }[]>()
      .exec();
  },
};
