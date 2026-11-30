import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import type mongoose from 'mongoose';
import type { AppDeps } from '../../app.js';
import { maskMobile } from '../../lib/mask.js';
import { otpRepository } from './auth.repository.js';
import type { OtpPurpose } from './otp-sender.js';

/** OTP rules (A5, P4). */
export const OTP_RULES = {
  ttlMs: 5 * 60_000,
  maxAttempts: 3,
  resendCooldownMs: 30_000,
  maxPerHour: 5,
} as const;

const HOUR = 3_600_000;

export function createOtpService(deps: AppDeps) {
  const hmac = (userId: mongoose.Types.ObjectId, purpose: OtpPurpose, code: string) =>
    createHmac('sha256', deps.config.otpSecret).update(`${userId.toString()}:${purpose}:${code}`).digest();

  return {
    /**
     * Issues and sends a new OTP unless the cooldown or hourly cap applies (then silently skips:
     * callers always answer 202, so limits reveal nothing). Returns whether one was sent.
     */
    async issue(user: { _id: mongoose.Types.ObjectId; mobile: string }, purpose: OtpPurpose): Promise<boolean> {
      const now = deps.clock.now();
      const latest = await otpRepository.latest(user._id, purpose);
      if (latest && now.getTime() - latest.createdAt.getTime() < OTP_RULES.resendCooldownMs) return false;
      const issuedLastHour = await otpRepository.countSince(user._id, purpose, new Date(now.getTime() - HOUR));
      if (issuedLastHour >= OTP_RULES.maxPerHour) {
        deps.logger.warn({ event: 'otp_hourly_cap', purpose, mobile: maskMobile(user.mobile) }, 'otp hourly cap reached');
        return false;
      }

      const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
      await otpRepository.invalidateActive(user._id, purpose, now);
      await otpRepository.create({
        userId: user._id,
        purpose,
        codeHash: hmac(user._id, purpose, code).toString('hex'),
        createdAt: now,
        expiresAt: new Date(now.getTime() + OTP_RULES.ttlMs),
        purgeAt: new Date(now.getTime() + HOUR),
      });
      await deps.otpSender.send(user.mobile, code, purpose);
      deps.logger.info({ event: 'otp_issued', purpose, mobile: maskMobile(user.mobile) }, 'otp issued');
      return true;
    },

    /** Constant-time check; wrong codes count toward the attempt limit; success consumes the OTP. */
    async verify(userId: mongoose.Types.ObjectId, purpose: OtpPurpose, code: string): Promise<boolean> {
      const now = deps.clock.now();
      const otp = await otpRepository.findActive(userId, purpose);
      if (!otp || otp.expiresAt <= now || otp.attempts >= OTP_RULES.maxAttempts) return false;
      const expected = Buffer.from(otp.codeHash, 'hex');
      const actual = hmac(userId, purpose, code);
      if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
        await otpRepository.recordFailure(otp._id, OTP_RULES.maxAttempts, now);
        return false;
      }
      return otpRepository.consume(otp._id, OTP_RULES.maxAttempts, now);
    },
  };
}

export type OtpService = ReturnType<typeof createOtpService>;
