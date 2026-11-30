import mongoose, { type ClientSession } from 'mongoose';
import type { AdminAction } from '@grievance/shared';
import { canonicalJson } from '../../lib/canonical-json.js';
import { GENESIS_HASH, sha256Hex } from '../complaint-events/hash-chain.js';
import { AdminEventModel, type AdminEventDoc } from './admin-event.model.js';

const { trusted } = mongoose;

export interface AdminChanges {
  code?: string;
  nameEn?: string;
  nameHi?: string;
  active?: boolean;
  departmentId?: mongoose.Types.ObjectId;
}

export interface AdminEventInput {
  action: AdminAction;
  actorId: mongoose.Types.ObjectId;
  targetType: 'DEPARTMENT' | 'OFFICER';
  targetId: mongoose.Types.ObjectId;
  changes: AdminChanges;
  createdAt: Date;
}

type Hashed = Omit<AdminEventDoc, '_id' | 'hash'>;

export function adminEventHash(e: Hashed): string {
  const { seq, action, actorId, actorRole, targetType, targetId, changes, createdAt, prevHash } = e;
  return sha256Hex(prevHash + canonicalJson({ seq, action, actorId, actorRole, targetType, targetId, changes, createdAt }));
}

/**
 * Append-only (C4): `append` and `find*` only. The global sequence comes from a counter incremented **inside** the
 * caller's transaction, so concurrent admin writes conflict and are retried one after another - the chain cannot fork.
 */
export const adminEventRepository = {
  async append(input: AdminEventInput, session: ClientSession): Promise<void> {
    const counter = await mongoose.connection
      .collection<{ _id: string; seq: number }>('counters')
      .findOneAndUpdate({ _id: 'admin-events' }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after', session });
    const seq = counter!.seq;
    const prev = seq > 1 ? await AdminEventModel.findOne({ seq: seq - 1 }).session(session).lean<AdminEventDoc>().exec() : null;
    const fields: Hashed = { ...input, seq, actorRole: 'ADMIN', prevHash: prev?.hash ?? GENESIS_HASH } as Hashed;
    await AdminEventModel.create([{ ...fields, hash: adminEventHash(fields) }], { session });
  },

  findPage(filter: { from?: Date; to?: Date; actorId?: string; action?: string; before?: { createdAt: Date; id: mongoose.Types.ObjectId }; limit: number }) {
    const and: Record<string, unknown>[] = [];
    if (filter.from) and.push({ createdAt: trusted({ $gte: filter.from }) });
    if (filter.to) and.push({ createdAt: trusted({ $lte: filter.to }) });
    if (filter.actorId) and.push({ actorId: new mongoose.Types.ObjectId(filter.actorId) });
    if (filter.action) and.push({ action: filter.action });
    if (filter.before) {
      and.push({ $or: [{ createdAt: trusted({ $lt: filter.before.createdAt }) }, { createdAt: filter.before.createdAt, _id: trusted({ $lt: filter.before.id }) }] });
    }
    return AdminEventModel.find(and.length ? { $and: and } : {}).sort({ createdAt: -1, _id: -1 }).limit(filter.limit).lean<AdminEventDoc[]>().exec();
  },

  findAllInOrder(): Promise<AdminEventDoc[]> {
    return AdminEventModel.find().sort({ seq: 1 }).lean<AdminEventDoc[]>().exec();
  },
};
