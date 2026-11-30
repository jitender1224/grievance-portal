import mongoose, { Schema, type InferSchemaType } from 'mongoose';
import { ACTOR_ROLES, COMPLAINT_STATUSES, EVENT_REASON_CODES, EVENT_TYPES } from '@grievance/shared';
import { makeAppendOnly } from './append-only.js';

/**
 * `complaint_events` - append-only source of truth (DESIGN.md section 3, C4, C5).
 * IDs and codes only, never personal data (ADR-0002 decision 5); free text lives in `complaint_notes` (ADR-0005).
 */
const eventSchema = new Schema(
  {
    complaintId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    seq: { type: Number, required: true, min: 1, immutable: true },
    type: { type: String, enum: EVENT_TYPES, required: true, immutable: true },
    fromStatus: { type: String, enum: COMPLAINT_STATUSES, default: null, immutable: true },
    toStatus: { type: String, enum: COMPLAINT_STATUSES, default: null, immutable: true },
    actorId: { type: Schema.Types.ObjectId, default: null, immutable: true },
    actorRole: { type: String, enum: ACTOR_ROLES, required: true, immutable: true },
    reasonCode: { type: String, enum: [...EVENT_REASON_CODES, null], default: null, immutable: true },
    noteId: { type: Schema.Types.ObjectId, default: null, immutable: true },
    noteSha256: { type: String, default: null, immutable: true },
    metadata: {
      type: new Schema(
        {
          departmentId: { type: Schema.Types.ObjectId, default: undefined },
          fromDepartmentId: { type: Schema.Types.ObjectId, default: undefined },
          attachmentId: { type: Schema.Types.ObjectId, default: undefined },
        },
        { _id: false },
      ),
      default: null,
      immutable: true,
    },
    createdAt: { type: Date, required: true, immutable: true },
    prevHash: { type: String, required: true, immutable: true },
    hash: { type: String, required: true, immutable: true },
  },
  { strict: 'throw', versionKey: false },
);

eventSchema.index({ complaintId: 1, seq: 1 }, { unique: true });
eventSchema.index({ createdAt: -1, _id: -1 });
makeAppendOnly(eventSchema, 'complaint_events');

export type ComplaintEventDoc = InferSchemaType<typeof eventSchema> & { _id: mongoose.Types.ObjectId };

export const ComplaintEventModel = mongoose.model('ComplaintEvent', eventSchema, 'complaint_events');
