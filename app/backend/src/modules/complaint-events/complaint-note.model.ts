import mongoose, { Schema, type InferSchemaType } from 'mongoose';
import { makeAppendOnly } from './append-only.js';

/**
 * `complaint_notes` - free text attached to events (ADR-0005). The app only inserts and reads; the event keeps the
 * note's sha256 so the hash chain still verifies if a future audited DPDP erasure redacts `text` outside the app.
 */
const noteSchema = new Schema(
  {
    complaintId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    authorId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    text: { type: String, required: true, immutable: true },
    sha256: { type: String, required: true, immutable: true },
    createdAt: { type: Date, required: true, immutable: true },
  },
  { strict: 'throw', versionKey: false },
);

noteSchema.index({ complaintId: 1 });
makeAppendOnly(noteSchema, 'complaint_notes');

export type ComplaintNoteDoc = InferSchemaType<typeof noteSchema> & { _id: mongoose.Types.ObjectId };

export const ComplaintNoteModel = mongoose.model('ComplaintNote', noteSchema, 'complaint_notes');
