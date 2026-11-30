import mongoose, { Schema, type InferSchemaType } from 'mongoose';

/**
 * OTPs (A5, P4): HMAC of the code only, never the code or the mobile.
 * `expiresAt` = validity (5 min); `purgeAt` keeps the record 1 h for the hourly cap, then TTL deletes it.
 */
const otpSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    purpose: { type: String, enum: ['VERIFY_MOBILE', 'RESET_PASSWORD'], required: true },
    codeHash: { type: String, required: true },
    attempts: { type: Number, required: true, default: 0 },
    createdAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    purgeAt: { type: Date, required: true },
    consumedAt: { type: Date, default: null },
    invalidatedAt: { type: Date, default: null },
  },
  { strict: 'throw', versionKey: false },
);

otpSchema.index({ userId: 1, purpose: 1, createdAt: -1 });
otpSchema.index({ purgeAt: 1 }, { expireAfterSeconds: 0 });

export type OtpDoc = InferSchemaType<typeof otpSchema> & { _id: mongoose.Types.ObjectId };
export const OtpModel = mongoose.model('Otp', otpSchema, 'otps');
