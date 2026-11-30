import type { Request, RequestHandler, Response } from 'express';
import type {
  ChangePasswordInput,
  LoginInput,
  RegisterInput,
  ResetPasswordInput,
  VerifyOtpInput,
} from '@grievance/shared';
import { Errors } from '../../lib/errors.js';
import type { AuthService } from './auth.service.js';
import { COOKIE, accessCookieOptions, clearAuthCookies, refreshCookieOptions } from './cookies.js';
import type { IssuedTokens } from './token.service.js';

const ACCEPTED = { status: 'ACCEPTED' } as const;

function setSessionCookies(res: Response, issued: IssuedTokens): void {
  res.cookie(COOKIE.access, issued.accessToken, accessCookieOptions(issued.cookieMaxAgeMs));
  res.cookie(COOKIE.refresh, issued.refreshToken, refreshCookieOptions(issued.cookieMaxAgeMs));
  res.setHeader('Cache-Control', 'no-store');
}

const cookie = (req: Request, name: string) => (req.cookies as Record<string, string | undefined>)[name];

/** Thin HTTP mapping only (add-api-module step 3): request -> service -> response. */
export function authController(service: AuthService) {
  const handlers = {
    register: (async (req, res) => {
      await service.register(req.body as RegisterInput, req.ip);
      res.status(202).json(ACCEPTED);
    }) satisfies RequestHandler,

    verifyOtp: (async (req, res) => {
      await service.verifyMobile(req.body as VerifyOtpInput);
      res.json({ status: 'VERIFIED' });
    }) satisfies RequestHandler,

    resendOtp: (async (req, res) => {
      await service.resendVerification((req.body as { mobile: string }).mobile);
      res.status(202).json(ACCEPTED);
    }) satisfies RequestHandler,

    login: (async (req, res) => {
      const { user, issued } = await service.login(req.body as LoginInput, req.ip);
      setSessionCookies(res, issued);
      res.json({ user });
    }) satisfies RequestHandler,

    refresh: (async (req, res) => {
      const issued = await service.tokens.rotate(cookie(req, COOKIE.refresh));
      if (!issued) {
        clearAuthCookies(res);
        throw Errors.unauthenticated();
      }
      setSessionCookies(res, issued);
      res.json({ status: 'REFRESHED' });
    }) satisfies RequestHandler,

    logout: (async (req, res) => {
      await service.tokens.revokeFromCookies(cookie(req, COOKIE.access), cookie(req, COOKIE.refresh));
      clearAuthCookies(res);
      res.status(204).end();
    }) satisfies RequestHandler,

    me: (async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.json({ user: await service.me(req.auth!) });
    }) satisfies RequestHandler,

    forgotPassword: (async (req, res) => {
      await service.forgotPassword((req.body as { mobile: string }).mobile);
      res.status(202).json(ACCEPTED);
    }) satisfies RequestHandler,

    resetPassword: (async (req, res) => {
      await service.resetPassword(req.body as ResetPasswordInput);
      res.json({ status: 'PASSWORD_RESET' });
    }) satisfies RequestHandler,

    changePassword: (async (req, res) => {
      const { user, issued } = await service.changePassword(req.auth!, req.body as ChangePasswordInput);
      setSessionCookies(res, issued);
      res.json({ user });
    }) satisfies RequestHandler,
  };
  return handlers;
}
