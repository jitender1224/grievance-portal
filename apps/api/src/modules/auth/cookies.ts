import type { CookieOptions, Response } from 'express';

/** Cookie names and flags (A2, P2, P7). Tokens never go to JS-readable storage or response bodies. */
export const COOKIE = {
  access: '__Host-access',
  refresh: '__Secure-refresh',
  csrf: '__Host-csrf',
  presession: '__Host-presession',
} as const;

export const REFRESH_COOKIE_PATH = '/api/auth';

const base: CookieOptions = { httpOnly: true, secure: true, sameSite: 'strict' };

export const accessCookieOptions = (maxAgeMs: number): CookieOptions => ({ ...base, path: '/', maxAge: maxAgeMs });
export const refreshCookieOptions = (maxAgeMs: number): CookieOptions => ({
  ...base,
  path: REFRESH_COOKIE_PATH,
  maxAge: maxAgeMs,
});
export const hostCookieOptions: CookieOptions = { ...base, path: '/' };

export function clearAuthCookies(res: Response): void {
  res.clearCookie(COOKIE.access, { ...base, path: '/' });
  res.clearCookie(COOKIE.refresh, { ...base, path: REFRESH_COOKIE_PATH });
}
