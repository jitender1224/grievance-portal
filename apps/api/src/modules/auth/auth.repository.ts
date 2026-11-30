import mongoose from 'mongoose';
import { OtpModel, type OtpDoc } from './otp.model.js';
import type { OtpPurpose } from './otp-sender.js';
import { RefreshTokenModel, type RefreshTokenDoc } from './refresh-token.model.js';
import { SessionModel, type SessionDoc } from './session.model.js';

const { trusted } = mongoose;

/** Sessions, refresh tokens and OTPs. Operators are wrapped in `trusted()` because sanitizeFilter is on (S2). */
export const sessionRepository = {
  async create(doc: SessionDoc): Promise<void> {
    await SessionModel.create(doc);
  },

  findActive(familyId: string): Promise<SessionDoc | null> {
    return SessionModel.findOne({ _id: familyId, revokedAt: null }).lean<SessionDoc>().exec();
  },

  async rotateJti(familyId: string, fromJti: string, toJti: string, previousValidUntil: Date): Promise<void> {
    await SessionModel.updateOne(
      { _id: familyId, revokedAt: null },
      { $set: { currentJti: toJti, previousJti: fromJti, previousJtiValidUntil: previousValidUntil } },
    );
  },

  async revoke(familyId: string, now: Date): Promise<void> {
    await SessionModel.updateOne({ _id: familyId, revokedAt: null }, { $set: { revokedAt: now } });
    await RefreshTokenModel.updateMany({ familyId, revokedAt: null }, { $set: { revokedAt: now } });
  },

  async revokeAllForUser(userId: mongoose.Types.ObjectId, now: Date): Promise<void> {
    const families = await SessionModel.find({ userId, revokedAt: null }, { _id: 1 }).lean<{ _id: string }[]>().exec();
    await SessionModel.updateMany({ userId, revokedAt: null }, { $set: { revokedAt: now } });
    if (families.length) {
      await RefreshTokenModel.updateMany(
        { familyId: trusted({ $in: families.map((f) => f._id) }), revokedAt: null },
        { $set: { revokedAt: now } },
      );
    }
  },
};

export const refreshTokenRepository = {
  async create(doc: { tokenHash: string; familyId: string; userId: mongoose.Types.ObjectId; expiresAt: Date }): Promise<void> {
    await RefreshTokenModel.create(doc);
  },

  findByHash(tokenHash: string): Promise<RefreshTokenDoc | null> {
    return RefreshTokenModel.findOne({ tokenHash }).lean<RefreshTokenDoc>().exec();
  },

  /** First use: atomically mark used and open the grace window. False if someone used it first. */
  async markUsed(id: mongoose.Types.ObjectId, now: Date, graceUntil: Date): Promise<boolean> {
    const res = await RefreshTokenModel.updateOne({ _id: id, usedAt: null, revokedAt: null }, { $set: { usedAt: now, graceUntil } });
    return res.modifiedCount === 1;
  },

  /** Second use inside the grace window, allowed exactly once. */
  async consumeGrace(id: mongoose.Types.ObjectId, now: Date): Promise<boolean> {
    const res = await RefreshTokenModel.updateOne(
      { _id: id, graceUsed: false, revokedAt: null, graceUntil: trusted({ $gt: now }) },
      { $set: { graceUsed: true } },
    );
    return res.modifiedCount === 1;
  },
};

export const otpRepository = {
  latest(userId: mongoose.Types.ObjectId, purpose: OtpPurpose): Promise<OtpDoc | null> {
    return OtpModel.findOne({ userId, purpose }).sort({ createdAt: -1 }).lean<OtpDoc>().exec();
  },

  countSince(userId: mongoose.Types.ObjectId, purpose: OtpPurpose, since: Date): Promise<number> {
    return OtpModel.countDocuments({ userId, purpose, createdAt: trusted({ $gt: since }) }).exec();
  },

  async invalidateActive(userId: mongoose.Types.ObjectId, purpose: OtpPurpose, now: Date): Promise<void> {
    await OtpModel.updateMany({ userId, purpose, consumedAt: null, invalidatedAt: null }, { $set: { invalidatedAt: now } });
  },

  async create(doc: Omit<OtpDoc, '_id' | 'attempts' | 'consumedAt' | 'invalidatedAt'>): Promise<void> {
    await OtpModel.create(doc);
  },

  findActive(userId: mongoose.Types.ObjectId, purpose: OtpPurpose): Promise<OtpDoc | null> {
    return OtpModel.findOne({ userId, purpose, consumedAt: null, invalidatedAt: null })
      .sort({ createdAt: -1 })
      .lean<OtpDoc>()
      .exec();
  },

  /** Records a wrong attempt; burns the OTP when the limit is reached. */
  async recordFailure(id: mongoose.Types.ObjectId, maxAttempts: number, now: Date): Promise<void> {
    const doc = await OtpModel.findOneAndUpdate(
      { _id: id, consumedAt: null, invalidatedAt: null },
      { $inc: { attempts: 1 } },
      { returnDocument: 'after', projection: { attempts: 1 } },
    )
      .lean<{ attempts: number }>()
      .exec();
    if (doc && doc.attempts >= maxAttempts) {
      await OtpModel.updateOne({ _id: id, invalidatedAt: null }, { $set: { invalidatedAt: now } });
    }
  },

  /** Single use: only one concurrent caller can consume it. */
  async consume(id: mongoose.Types.ObjectId, maxAttempts: number, now: Date): Promise<boolean> {
    const res = await OtpModel.updateOne(
      { _id: id, consumedAt: null, invalidatedAt: null, attempts: trusted({ $lt: maxAttempts }) },
      { $set: { consumedAt: now } },
    );
    return res.modifiedCount === 1;
  },
};
