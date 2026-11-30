import mongoose, { Schema, type InferSchemaType } from 'mongoose';
import { ADMIN_ACTIONS, ADMIN_TARGET_TYPES } from '@grievance/shared';
import { makeAppendOnly } from '../complaint-events/append-only.js';

/**
 * `admin_events` - append-only admin security log (ADR-0006, C4, C5). One global hash chain ordered by `seq`.
 * `changes` holds only non-personal values (department code/name/active, officer departmentId/active).
 */
const adminEventSchema = new Schema(
  {
    seq: { type: Number, required: true, min: 1, unique: true, immutable: true },
    action: { type: String, enum: ADMIN_ACTIONS, required: true, immutable: true },
    actorId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    actorRole: { type: String, enum: ['ADMIN'], required: true, immutable: true },
    targetType: { type: String, enum: ADMIN_TARGET_TYPES, required: true, immutable: true },
    targetId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    changes: {
      type: new Schema(
        {
          code: { type: String, default: undefined },
          nameEn: { type: String, default: undefined },
          nameHi: { type: String, default: undefined },
          active: { type: Boolean, default: undefined },
          departmentId: { type: Schema.Types.ObjectId, default: undefined },
        },
        { _id: false },
      ),
      required: true,
      immutable: true,
    },
    createdAt: { type: Date, required: true, immutable: true },
    prevHash: { type: String, required: true, immutable: true },
    hash: { type: String, required: true, immutable: true },
  },
  { strict: 'throw', versionKey: false },
);

adminEventSchema.index({ createdAt: -1, _id: -1 });
makeAppendOnly(adminEventSchema, 'admin_events');

export type AdminEventDoc = InferSchemaType<typeof adminEventSchema> & { _id: mongoose.Types.ObjectId };

export const AdminEventModel = mongoose.model('AdminEvent', adminEventSchema, 'admin_events');
