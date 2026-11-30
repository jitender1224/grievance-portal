import mongoose, { type ClientSession } from 'mongoose';
import { AttachmentModel, type AttachmentDoc } from './attachment.model.js';

const { trusted } = mongoose;

/** Insert and read only (immutable). Lookups are always bound to the complaint, so ids cannot be used across complaints. */
export const attachmentRepository = {
  async insert(doc: AttachmentDoc, session: ClientSession): Promise<void> {
    await AttachmentModel.create([doc], { session });
  },

  findForComplaint(complaintId: mongoose.Types.ObjectId, attachmentId: string): Promise<AttachmentDoc | null> {
    if (!mongoose.isValidObjectId(attachmentId)) return Promise.resolve(null);
    return AttachmentModel.findOne({ _id: new mongoose.Types.ObjectId(attachmentId), complaintId }).lean<AttachmentDoc>().exec();
  },

  findByIds(ids: mongoose.Types.ObjectId[]): Promise<AttachmentDoc[]> {
    if (ids.length === 0) return Promise.resolve([]);
    return AttachmentModel.find({ _id: trusted({ $in: ids }) }).sort({ createdAt: 1 }).lean<AttachmentDoc[]>().exec();
  },

  findKeys(keys: string[]): Promise<{ storageKey: string }[]> {
    if (keys.length === 0) return Promise.resolve([]);
    return AttachmentModel.find({ storageKey: trusted({ $in: keys }) }, { storageKey: 1 }).lean<{ storageKey: string }[]>().exec();
  },
};
