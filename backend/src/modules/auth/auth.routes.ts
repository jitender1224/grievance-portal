import { Router, type RequestHandler } from 'express';
import {
  changePasswordSchema,
  loginSchema,
  mobileOnlySchema,
  registerSchema,
  resetPasswordSchema,
  verifyOtpSchema,
} from '@grievance/shared';
import type { AppDeps } from '../../app.js';
import { RATE_LIMITS } from '../../config/rate-limits.js';
import { requireAuth } from '../../middleware/auth.js';
import { limiter } from '../../middleware/rate-limit.js';
import { validateBody } from '../../middleware/validate.js';
import { authController } from './auth.controller.js';
import { createAuthService } from './auth.service.js';

/**
 * /api/auth - reference slice for every later module (knowledge/stack.md).
 * Per route: IP limit -> Zod validation -> identifier limit -> (auth) -> controller.
 */
export function authRouter(deps: AppDeps, issueCsrf: RequestHandler): Router {
  const router = Router();
  const c = authController(createAuthService(deps));
  const authDuringPasswordChange = requireAuth(deps, { allowDuringPasswordChange: true });
  const L = (spec: (typeof RATE_LIMITS)[keyof typeof RATE_LIMITS]) => limiter(deps, spec);

  router.get('/csrf', issueCsrf);

  router.post('/register', L(RATE_LIMITS.registerIp), L(RATE_LIMITS.otpSendIp), validateBody(registerSchema), c.register);
  router.post('/otp/verify', L(RATE_LIMITS.otpVerifyIp), validateBody(verifyOtpSchema), c.verifyOtp);
  router.post('/otp/resend', L(RATE_LIMITS.otpSendIp), validateBody(mobileOnlySchema), c.resendOtp);

  router.post('/login', L(RATE_LIMITS.loginIp), validateBody(loginSchema), L(RATE_LIMITS.loginMobile), c.login);
  router.post('/refresh', L(RATE_LIMITS.refreshIp), c.refresh);
  router.post('/logout', c.logout);
  router.get('/me', authDuringPasswordChange, c.me);

  router.post('/password/forgot', L(RATE_LIMITS.otpSendIp), validateBody(mobileOnlySchema), c.forgotPassword);
  router.post('/password/reset', L(RATE_LIMITS.otpVerifyIp), validateBody(resetPasswordSchema), c.resetPassword);
  router.post(
    '/password/change',
    authDuringPasswordChange,
    L(RATE_LIMITS.passwordChangeUser),
    validateBody(changePasswordSchema),
    c.changePassword,
  );

  return router;
}
