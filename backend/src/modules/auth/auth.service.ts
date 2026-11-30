import {
  CONSENT_VERSION,
  MAX_LOGIN_ATTEMPTS,
  type ChangePasswordInput,
  type LoginInput,
  type RegisterInput,
  type ResetPasswordInput,
  type Role,
  type UserDto,
  type VerifyOtpInput,
} from '@grievance/shared';
import type { AppDeps } from '../../app.js';
import { Errors } from '../../lib/errors.js';
import { maskMobile } from '../../lib/mask.js';
import { toUserDto, userRepository, type User } from '../users/user.repository.js';
import { createOtpService } from './otp.service.js';
import { hashPassword, meetsPasswordPolicy, needsRehash, verifyDummy, verifyPassword } from './password.js';
import { createTokenService, type AuthContext, type IssuedTokens } from './token.service.js';

const LOCK_MS = 15 * 60_000;
const PENDING_SIGNUP_MS = 24 * 3_600_000;

const isDuplicateKey = (err: unknown) => (err as { code?: number } | null)?.code === 11000;

export function createAuthService(deps: AppDeps) {
  const tokens = createTokenService(deps);
  const otp = createOtpService(deps);
  const now = () => deps.clock.now();
  const log = deps.logger;

  /** Generic checks that do not depend on an existing account, so they answer identically for unknown mobiles. */
  const genericPolicy = (password: string, mobile: string, role: Role = 'CITIZEN') =>
    meetsPasswordPolicy(password, { role, mobile, name: '' });

  return {
    tokens,

    /** Always 202-equivalent: never reveals whether the mobile is registered (P4). */
    async register(input: RegisterInput, ip: string | undefined): Promise<void> {
      if (input.consent.version !== CONSENT_VERSION) {
        throw Errors.validation([{ path: 'consent.version', issue: 'CONSENT_VERSION_MISMATCH' }]);
      }
      if (!meetsPasswordPolicy(input.password, { role: 'CITIZEN', mobile: input.mobile, name: input.name })) {
        throw Errors.passwordPolicy();
      }
      const t = now();
      const existing = await userRepository.findByMobile(input.mobile);
      if (existing?.mobileVerified) {
        log.info({ event: 'register_existing_verified', mobile: maskMobile(input.mobile), ip }, 'register for verified mobile ignored');
        return;
      }
      const fields = {
        name: input.name,
        passwordHash: await hashPassword(input.password),
        preferredLanguage: input.preferredLanguage,
        consentVersion: input.consent.version,
        now: t,
        pendingExpiresAt: new Date(t.getTime() + PENDING_SIGNUP_MS),
      };
      let user: User | null = existing;
      if (existing) {
        await userRepository.updatePendingCitizen(existing._id, fields);
      } else {
        try {
          user = await userRepository.createPendingCitizen({ ...fields, mobile: input.mobile });
        } catch (err) {
          if (!isDuplicateKey(err)) throw err;
          return; // concurrent registration for the same mobile - same 202
        }
      }
      log.info({ event: 'register_pending', mobile: maskMobile(input.mobile), ip }, 'pending sign-up stored');
      if (user) await otp.issue(user, 'VERIFY_MOBILE');
    },

    async verifyMobile(input: VerifyOtpInput): Promise<void> {
      const user = await userRepository.findByMobile(input.mobile);
      if (!user || user.mobileVerified || !(await otp.verify(user._id, 'VERIFY_MOBILE', input.code))) {
        throw Errors.otpInvalid();
      }
      await userRepository.markMobileVerified(user._id);
      log.info({ event: 'mobile_verified', mobile: maskMobile(user.mobile) }, 'mobile verified');
    },

    async resendVerification(mobile: string): Promise<void> {
      const user = await userRepository.findByMobile(mobile);
      if (user && !user.mobileVerified) await otp.issue(user, 'VERIFY_MOBILE');
    },

    /**
     * Login with atomic lockout (A4, P3). Wrong password, unknown mobile and locked account
     * all return the same 401 and spend the same argon2 time.
     */
    async login(input: LoginInput, ip: string | undefined): Promise<{ user: UserDto; issued: IssuedTokens }> {
      const masked = maskMobile(input.mobile);
      const user = await userRepository.findByMobile(input.mobile);
      if (!user) {
        await verifyDummy(input.password);
        log.info({ event: 'login_failed', reason: 'unknown', mobile: masked, ip }, 'login failed');
        throw Errors.invalidCredentials();
      }

      if (user.disabledAt) {
        // Same answer and timing as a wrong password: never reveal that the account exists (A4, plan 03 H9).
        await verifyDummy(input.password);
        log.info({ event: 'login_blocked', reason: 'disabled', mobile: masked, ip }, 'login blocked: account disabled');
        throw Errors.invalidCredentials();
      }

      const t = now();
      if (user.lockedUntil && user.lockedUntil <= t) await userRepository.clearExpiredLock(user._id, t);
      const attempt = await userRepository.reserveLoginAttempt(user._id);
      if (attempt === null || attempt > MAX_LOGIN_ATTEMPTS) {
        if (attempt !== null) await userRepository.lock(user._id, new Date(t.getTime() + LOCK_MS));
        await verifyDummy(input.password);
        log.info({ event: 'login_blocked', reason: 'locked', mobile: masked, ip }, 'login blocked: account locked');
        throw Errors.invalidCredentials();
      }

      if (!(await verifyPassword(user.passwordHash, input.password))) {
        if (attempt >= MAX_LOGIN_ATTEMPTS && (await userRepository.lock(user._id, new Date(t.getTime() + LOCK_MS)))) {
          log.warn({ event: 'account_locked', mobile: masked, ip, attempts: attempt }, 'account locked after failed logins');
        } else {
          log.info({ event: 'login_failed', reason: 'password', mobile: masked, ip, attempts: attempt }, 'login failed');
        }
        throw Errors.invalidCredentials();
      }

      const rehash = needsRehash(user.passwordHash) ? await hashPassword(input.password) : undefined;
      await userRepository.loginSucceeded(user._id, rehash);
      if (!user.mobileVerified) throw Errors.mobileNotVerified();

      const issued = await tokens.createSession(user);
      log.info({ event: 'login_succeeded', mobile: masked, role: user.role, ip }, 'login succeeded');
      return { user: toUserDto(user), issued };
    },

    async me(auth: AuthContext): Promise<UserDto> {
      const user = await userRepository.findById(auth.userId);
      if (!user) throw Errors.unauthenticated();
      return toUserDto(user);
    },

    async forgotPassword(mobile: string): Promise<void> {
      const user = await userRepository.findByMobile(mobile);
      if (user?.mobileVerified) await otp.issue(user, 'RESET_PASSWORD');
    },

    /** Policy is checked before the OTP, so a rejected password does not burn the code. */
    async resetPassword(input: ResetPasswordInput): Promise<void> {
      if (!genericPolicy(input.newPassword, input.mobile)) throw Errors.passwordPolicy();
      const user = await userRepository.findByMobile(input.mobile);
      if (!user || !user.mobileVerified) throw Errors.otpInvalid();
      const role = user.role as Role;
      if (
        !meetsPasswordPolicy(input.newPassword, { role, mobile: user.mobile, name: user.name }) ||
        (await verifyPassword(user.passwordHash, input.newPassword))
      ) {
        throw Errors.passwordPolicy();
      }
      if (!(await otp.verify(user._id, 'RESET_PASSWORD', input.code))) throw Errors.otpInvalid();

      await userRepository.setPassword(user._id, await hashPassword(input.newPassword), { mustChangePassword: false });
      await tokens.revokeAllForUser(user._id);
      log.info({ event: 'password_reset', mobile: maskMobile(user.mobile) }, 'password reset; all sessions revoked');
    },

    async changePassword(auth: AuthContext, input: ChangePasswordInput): Promise<{ user: UserDto; issued: IssuedTokens }> {
      const user = await userRepository.findById(auth.userId);
      if (!user) throw Errors.unauthenticated();
      if (!(await verifyPassword(user.passwordHash, input.currentPassword))) throw Errors.invalidCurrentPassword();
      const role = user.role as Role;
      if (
        !meetsPasswordPolicy(input.newPassword, { role, mobile: user.mobile, name: user.name }) ||
        input.newPassword.normalize('NFKC') === input.currentPassword.normalize('NFKC')
      ) {
        throw Errors.passwordPolicy();
      }
      await userRepository.setPassword(user._id, await hashPassword(input.newPassword), { mustChangePassword: false });
      await tokens.revokeAllForUser(user._id);
      const updated = { ...user, mustChangePassword: false };
      const issued = await tokens.createSession(updated);
      log.info({ event: 'password_changed', mobile: maskMobile(user.mobile) }, 'password changed; other sessions revoked');
      return { user: toUserDto(updated), issued };
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
