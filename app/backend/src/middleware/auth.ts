import type { RequestHandler } from 'express';
import type { Role } from '@grievance/shared';
import type { AppDeps } from '../app.js';
import { Errors } from '../lib/errors.js';
import { COOKIE } from '../modules/auth/cookies.js';
import { createTokenService, type AuthContext } from '../modules/auth/token.service.js';

declare module 'express-serve-static-core' {
  interface Request {
    auth?: AuthContext;
  }
}

/**
 * Authenticates from the access cookie only (no bearer header). Identity comes solely from the
 * verified session (S8). While a password change is pending, only routes that opt in are reachable (P6).
 */
export function requireAuth(deps: AppDeps, opts: { allowDuringPasswordChange?: boolean } = {}): RequestHandler {
  const tokens = createTokenService(deps);
  return async (req, _res, next) => {
    const cookies = req.cookies as Record<string, string | undefined>;
    const auth = await tokens.authenticate(cookies[COOKIE.access]);
    if (!auth) return next(Errors.unauthenticated());
    if (auth.mustChangePassword && !opts.allowDuringPasswordChange) return next(Errors.passwordChangeRequired());
    req.auth = auth;
    next();
  };
}

/** Role gate. Deny by default (C3): an officer without a department is refused. */
export function requireRole(...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    const auth = req.auth;
    if (!auth) return next(Errors.unauthenticated());
    if (!roles.includes(auth.role)) return next(Errors.forbidden());
    if (auth.role === 'OFFICER' && !auth.departmentId) return next(Errors.forbidden());
    next();
  };
}

/**
 * Ownership / department scope for repository queries (C1, C2). Later slices merge this into every
 * complaint query so another citizen's or department's record returns 404.
 */
export function scopeFilter(auth: AuthContext): { citizenId?: string; departmentId?: string } {
  switch (auth.role) {
    case 'CITIZEN':
      return { citizenId: auth.userId };
    case 'OFFICER':
      if (!auth.departmentId) throw Errors.forbidden();
      return { departmentId: auth.departmentId };
    case 'ADMIN':
      return {};
  }
}
