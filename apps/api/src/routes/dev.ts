import { Router } from 'express';
import { mobileSchema } from '@grievance/shared';
import type { AppDeps } from '../app.js';
import { Errors } from '../lib/errors.js';
import { MemoryOtpSender } from '../modules/auth/otp-sender.js';

/**
 * Development-only helpers (P4). Mounted only when NODE_ENV=development and DEV_OTP_ENDPOINT=true;
 * env validation refuses the flag in any other environment. Read-only: never changes state.
 */
export function devRouter(deps: AppDeps): Router {
  const router = Router();
  router.get('/otp', (req, res, next) => {
    const parsed = mobileSchema.safeParse(req.query.mobile);
    if (!parsed.success) return next(Errors.validation([{ path: 'mobile', issue: 'MOBILE_INVALID' }]));
    if (!(deps.otpSender instanceof MemoryOtpSender)) return next(Errors.notFound());
    const code = deps.otpSender.latest(parsed.data);
    if (!code) return next(Errors.notFound());
    res.setHeader('Cache-Control', 'no-store');
    res.json({ code: code.code, purpose: code.purpose });
  });
  return router;
}
