import mongoose, { Schema, type InferSchemaType } from 'mongoose';
import { makeAppendOnly } from '../complaint-events/append-only.js';
import { ALLOWED_MIME } from './file-inspect.js';

/** `attachments` - immutable, never deleted (DESIGN.md section 5). `storageKey` is never exposed. */
const attachmentSchema = new Schema(
  {
    complaintId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    uploaderId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    storageKey: { type: String, required: true, unique: true, immutable: true },
    detectedMime: { type: String, enum: ALLOWED_MIME, required: true, immutable: true },
    size: { type: Number, required: true, min: 1, immutable: true },
    sha256: { type: String, required: true, immutable: true },
    originalName: { type: String, required: true, maxlength: 120, immutable: true },
    createdAt: { type: Date, required: true, immutable: true },
  },
  { strict: 'throw', versionKey: false },
);

attachmentSchema.index({ complaintId: 1 });
makeAppendOnly(attachmentSchema, 'attachments');

export type AttachmentDoc = InferSchemaType<typeof attachmentSchema> & { _id: mongoose.Types.ObjectId };

export const AttachmentModel = mongoose.model('Attachment', attachmentSchema, 'attachments');
