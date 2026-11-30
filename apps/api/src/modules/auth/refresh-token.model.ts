import mongoose, { Schema, type InferSchemaType } from 'mongoose';

/** Opaque refresh tokens: only the SHA-256 hash is stored (A3, P2). */
const refreshTokenSchema = new Schema(
  {
    tokenHash: { type: String, required: true, unique: true },
    familyId: { type: String, required: true, index: true },
    userId: { type: Schema.Types.ObjectId, required: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
    graceUntil: { type: Date, default: null },
    graceUsed: { type: Boolean, required: true, default: false },
    revokedAt: { type: Date, default: null },
  },
  { strict: 'throw', versionKey: false },
);

// Kept one day past expiry so late reuse is still recognised, then deleted.
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 24 * 3600 });

export type RefreshTokenDoc = InferSchemaType<typeof refreshTokenSchema> & { _id: mongoose.Types.ObjectId };
export const RefreshTokenModel = mongoose.model('RefreshToken', refreshTokenSchema, 'refresh_tokens');
