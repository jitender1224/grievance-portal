import mongoose, { type ClientSession } from 'mongoose';
import type { ActorRole, ComplaintStatus, EventReasonCode, EventType } from '@grievance/shared';
import { ComplaintEventModel, type ComplaintEventDoc } from './complaint-event.model.js';
import { ComplaintNoteModel, type ComplaintNoteDoc } from './complaint-note.model.js';
import { GENESIS_HASH, eventHash, sha256Hex } from './hash-chain.js';

const { trusted } = mongoose;

export interface AppendEventInput {
  complaintId: mongoose.Types.ObjectId;
  type: EventType;
  fromStatus: ComplaintStatus | null;
  toStatus: ComplaintStatus | null;
  actorId: mongoose.Types.ObjectId | null;
  actorRole: ActorRole;
  reasonCode?: EventReasonCode | null;
  note?: { id: mongoose.Types.ObjectId; sha256: string } | null;
  departmentId?: mongoose.Types.ObjectId | null;
  createdAt: Date;
}

/**
 * Layer 1 of the append-only design (C4): only `append*` and `find*` exist - no update or delete methods.
 * Must run inside the transaction that changes the complaint, so `seq` and `prevHash` cannot fork.
 */
export const complaintEventRepository = {
  async append(input: AppendEventInput, session: ClientSession): Promise<ComplaintEventDoc> {
    const last = await ComplaintEventModel.findOne({ complaintId: input.complaintId })
      .sort({ seq: -1 })
      .session(session)
      .lean<ComplaintEventDoc>()
      .exec();
    const fields = {
      complaintId: input.complaintId,
      seq: (last?.seq ?? 0) + 1,
      type: input.type,
      fromStatus: input.fromStatus,
      toStatus: input.toStatus,
      actorId: input.actorId,
      actorRole: input.actorRole,
      reasonCode: input.reasonCode ?? null,
      noteId: input.note?.id ?? null,
      noteSha256: input.note?.sha256 ?? null,
      metadata: input.departmentId ? { departmentId: input.departmentId } : null,
      createdAt: input.createdAt,
      prevHash: last?.hash ?? GENESIS_HASH,
    };
    const [doc] = await ComplaintEventModel.create([{ ...fields, hash: eventHash(fields) }], { session });
    return doc!.toObject() as ComplaintEventDoc;
  },

  async appendNote(
    input: { complaintId: mongoose.Types.ObjectId; authorId: mongoose.Types.ObjectId; text: string; createdAt: Date },
    session: ClientSession,
  ): Promise<{ id: mongoose.Types.ObjectId; sha256: string }> {
    const sha256 = sha256Hex(input.text);
    const [doc] = await ComplaintNoteModel.create([{ ...input, sha256 }], { session });
    return { id: doc!._id, sha256 };
  },

  findByComplaint(complaintId: mongoose.Types.ObjectId): Promise<ComplaintEventDoc[]> {
    return ComplaintEventModel.find({ complaintId }).sort({ seq: 1 }).lean<ComplaintEventDoc[]>().exec();
  },

  findNotesByIds(ids: mongoose.Types.ObjectId[]): Promise<ComplaintNoteDoc[]> {
    if (ids.length === 0) return Promise.resolve([]);
    return ComplaintNoteModel.find({ _id: trusted({ $in: ids }) }).lean<ComplaintNoteDoc[]>().exec();
  },
};
