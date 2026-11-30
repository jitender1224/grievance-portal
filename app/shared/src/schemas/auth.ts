import { z } from 'zod';

export const ROLES = ['CITIZEN', 'OFFICER', 'ADMIN'] as const;
export type Role = (typeof ROLES)[number];

export const LANGUAGES = ['en', 'hi'] as const;
export type Language = (typeof LANGUAGES)[number];

/** Consent text version currently shown to citizens (placeholder until legal supplies it). */
export const CONSENT_VERSION = 'v0-draft';

/** Password length rules (plan 01, P9). Blocklist and name/mobile checks run on the server. */
export const PASSWORD_MIN_LENGTH: Record<Role, number> = { CITIZEN: 12, OFFICER: 15, ADMIN: 15 };
export const PASSWORD_MAX_LENGTH = 64;

const INDIAN_MOBILE = /^(?:\+91|0)?([6-9]\d{9})$/;

/** Accepts 10 digits with an optional +91 / 0 prefix; outputs E.164 (+91XXXXXXXXXX). */
export const mobileSchema = z
  .string()
  .trim()
  .max(16)
  .regex(INDIAN_MOBILE, { message: 'MOBILE_INVALID' })
  .transform((value) => `+91${INDIAN_MOBILE.exec(value)?.[1] ?? ''}`);

/** Login accepts any stored password length; policy is enforced when a password is set. */
const loginPasswordSchema = z.string().min(1).max(PASSWORD_MAX_LENGTH);

/** Minimum citizen length; staff minimum (15) is enforced by the server. */
export const newPasswordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH.CITIZEN, { message: 'PASSWORD_TOO_SHORT' })
  .max(PASSWORD_MAX_LENGTH, { message: 'PASSWORD_TOO_LONG' });

const otpCodeSchema = z.string().regex(/^\d{6}$/, { message: 'OTP_FORMAT' });

export const registerSchema = z.strictObject({
  name: z.string().trim().min(2).max(100),
  mobile: mobileSchema,
  password: newPasswordSchema,
  preferredLanguage: z.enum(LANGUAGES).default('en'),
  consent: z.strictObject({
    accepted: z.literal(true),
    version: z.string().min(1).max(32),
  }),
});

export const loginSchema = z.strictObject({
  mobile: mobileSchema,
  password: loginPasswordSchema,
});

export const mobileOnlySchema = z.strictObject({ mobile: mobileSchema });

export const verifyOtpSchema = z.strictObject({
  mobile: mobileSchema,
  code: otpCodeSchema,
});

export const resetPasswordSchema = z.strictObject({
  mobile: mobileSchema,
  code: otpCodeSchema,
  newPassword: newPasswordSchema,
});

export const changePasswordSchema = z.strictObject({
  currentPassword: loginPasswordSchema,
  newPassword: newPasswordSchema,
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type VerifyOtpInput = z.infer<typeof verifyOtpSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

/** Public user shape returned by the API (never includes hashes or internal counters). */
export interface UserDto {
  id: string;
  name: string;
  role: Role;
  mobileMasked: string;
  preferredLanguage: Language;
  departmentId: string | null;
  mustChangePassword: boolean;
}
