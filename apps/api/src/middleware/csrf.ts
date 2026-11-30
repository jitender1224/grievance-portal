import { randomBytes } from 'node:crypto';
import type { Request, RequestHandler } from 'express';
import { doubleCsrf } from 'csrf-csrf';
import type { AppDeps } from '../app.js';
import { Errors } from '../lib/errors.js';
import { verifyAccessToken } from '../modules/auth/access-token.js';
import { COOKIE, hostCookieOptions } from '../modules/auth/cookies.js';

/**
 * Signed double-submit CSRF (S6, P7). The token is bound to the session family when logged in,
 * otherwise to a random httpOnly pre-session cookie, so login and register are protected too.
 */
export function createCsrf(deps: AppDeps): { protect: RequestHandler; issue: RequestHandler } {
  const sessionIdentifier = (req: Request): string => {
    const cookies = req.cookies as Record<string, string | undefined>;
    const claims = verifyAccessToken(deps.config.jwtAccessSecret, cookies[COOKIE.access], deps.clock.now(), {
      ignoreExpiration: true,
    });
    if (claims) return `fam:${claims.fam}`;
    const pre = cookies[COOKIE.presession];
    return pre ? `pre:${pre}` : '';
  };

  const { doubleCsrfProtection, generateCsrfToken } = doubleCsrf({
    getSecret: () => deps.config.csrfSecret,
    getSessionIdentifier: sessionIdentifier,
    cookieName: COOKIE.csrf,
    cookieOptions: { sameSite: 'strict', path: '/', secure: true, httpOnly: true },
    size: 32,
    getCsrfTokenFromRequest: (req) => req.get('x-csrf-token'),
  });

  const protect: RequestHandler = (req, res, next) => {
    if (sessionIdentifier(req) === '' && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      return next(Errors.csrf());
    }
    doubleCsrfProtection(req, res, (err?: unknown) => next(err ? Errors.csrf() : undefined));
  };

  const issue: RequestHandler = (req, res) => {
    const cookies = req.cookies as Record<string, string | undefined>;
    if (sessionIdentifier(req) === '') {
      const value = randomBytes(32).toString('base64url');
      res.cookie(COOKIE.presession, value, hostCookieOptions);
      cookies[COOKIE.presession] = value;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ csrfToken: generateCsrfToken(req, res, { overwrite: true }) });
  };

  return { protect, issue };
}
