import mongoose, { Schema, type InferSchemaType } from 'mongoose';
import { ROLES } from '@grievance/shared';

/**
 * One document per login session family (P2 amended). Every authenticated request checks it, so
 * revoking the family or rotating `currentJti` invalidates access JWTs immediately.
 */
const sessionSchema = new Schema(
  {
    _id: { type: String, required: true },
    userId: { type: Schema.Types.ObjectId, required: true, index: true },
    role: { type: String, enum: ROLES, required: true },
    departmentId: { type: Schema.Types.ObjectId, default: null },
    mustChangePassword: { type: Boolean, required: true },
    currentJti: { type: String, required: true },
    previousJti: { type: String, default: null },
    previousJtiValidUntil: { type: Date, default: null },
    absoluteExpiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    createdAt: { type: Date, required: true },
  },
  { strict: 'throw', versionKey: false },
);

sessionSchema.index({ absoluteExpiresAt: 1 }, { expireAfterSeconds: 24 * 3600 });

export type SessionDoc = InferSchemaType<typeof sessionSchema>;
export const SessionModel = mongoose.model('Session', sessionSchema, 'sessions');
