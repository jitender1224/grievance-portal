import type { LimitSpec } from '../middleware/rate-limit.js';

const MIN = 60_000;
const HOUR = 60 * MIN;

/**
 * Operational limits (plan 01, P8). Per-IP limits are deliberately generous because of carrier-grade NAT;
 * the tight limits are per mobile / per user, backed by lockout (A4) and OTP attempt caps (A5).
 */
export const RATE_LIMITS = {
  global: { name: 'global', windowMs: 15 * MIN, limit: 600, key: 'ip' },
  loginIp: { name: 'login-ip', windowMs: 15 * MIN, limit: 20, key: 'ip' },
  loginMobile: { name: 'login-mobile', windowMs: 15 * MIN, limit: 10, key: 'mobile' },
  registerIp: { name: 'register-ip', windowMs: HOUR, limit: 10, key: 'ip' },
  otpSendIp: { name: 'otp-send-ip', windowMs: HOUR, limit: 30, key: 'ip' },
  otpVerifyIp: { name: 'otp-verify-ip', windowMs: 15 * MIN, limit: 20, key: 'ip' },
  refreshIp: { name: 'refresh-ip', windowMs: 15 * MIN, limit: 120, key: 'ip' },
  passwordChangeUser: { name: 'password-change-user', windowMs: 15 * MIN, limit: 5, key: 'user' },
  // Plan 02, G15: complaints are per user (identity is verified, so these can be tight without hurting shared IPs).
  complaintCreateUser: { name: 'complaint-create-user', windowMs: HOUR, limit: 10, key: 'user' },
  complaintCreateDay: { name: 'complaint-create-day', windowMs: 24 * HOUR, limit: 30, key: 'user' },
  complaintActionUser: { name: 'complaint-action-user', windowMs: 15 * MIN, limit: 60, key: 'user' },
  // Plan 03, H6 / H13.
  attachmentDownloadUser: { name: 'attachment-download-user', windowMs: 15 * MIN, limit: 120, key: 'user' },
  adminWriteUser: { name: 'admin-write-user', windowMs: 15 * MIN, limit: 60, key: 'user' },
  adminReadUser: { name: 'admin-read-user', windowMs: 15 * MIN, limit: 60, key: 'user' },
} as const satisfies Record<string, LimitSpec>;
