import mongoose, { Schema, type InferSchemaType } from 'mongoose';
import { LANGUAGES, ROLES } from '@grievance/shared';

/**
 * DPDP-minimal user record (DESIGN.md section 3, P1-P3): no Aadhaar, no address.
 * Unverified sign-ups carry `pendingExpiresAt` and are deleted by TTL after 24 h (P4).
 */
const userSchema = new Schema(
  {
    role: { type: String, enum: ROLES, required: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    mobile: { type: String, required: true, unique: true },
    passwordHash: { type: String, required: true },
    mobileVerified: { type: Boolean, required: true, default: false },
    mustChangePassword: { type: Boolean, required: true, default: false },
    preferredLanguage: { type: String, enum: LANGUAGES, required: true, default: 'en' },
    departmentId: { type: Schema.Types.ObjectId, default: null },
    consent: {
      type: new Schema({ version: { type: String, required: true }, acceptedAt: { type: Date, required: true } }, { _id: false }),
      required: false,
    },
    failedLoginCount: { type: Number, required: true, default: 0 },
    lockedUntil: { type: Date, default: null },
    pendingExpiresAt: { type: Date, required: false },
    /** Set when an admin deactivates a staff account (plan 03 H9). Login is refused; accounts are never deleted. */
    disabledAt: { type: Date, default: null },
  },
  { timestamps: true, strict: 'throw' },
);

userSchema.index({ pendingExpiresAt: 1 }, { expireAfterSeconds: 0 });

export type UserDoc = InferSchemaType<typeof userSchema> & { _id: mongoose.Types.ObjectId };

export const UserModel = mongoose.model('User', userSchema, 'users');
