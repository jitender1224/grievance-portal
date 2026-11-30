import type { ErrorCode } from '@grievance/shared';

export interface FieldIssue {
  path: string;
  issue: string;
}

/** Expected, user-facing error. The message shown is looked up from `code` (i18n), never built here. */
export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly status: number,
    readonly fields?: FieldIssue[],
  ) {
    super(code);
    this.name = 'AppError';
  }
}

export const Errors = {
  validation: (fields: FieldIssue[]) => new AppError('VALIDATION_FAILED', 400, fields),
  invalidInput: () => new AppError('INVALID_INPUT', 400),
  invalidCredentials: () => new AppError('INVALID_CREDENTIALS', 401),
  mobileNotVerified: () => new AppError('MOBILE_NOT_VERIFIED', 403),
  otpInvalid: () => new AppError('OTP_INVALID', 400),
  passwordPolicy: () => new AppError('PASSWORD_POLICY', 400),
  invalidCurrentPassword: () => new AppError('INVALID_CURRENT_PASSWORD', 400),
  passwordChangeRequired: () => new AppError('PASSWORD_CHANGE_REQUIRED', 403),
  unauthenticated: () => new AppError('UNAUTHENTICATED', 401),
  forbidden: () => new AppError('FORBIDDEN', 403),
  notFound: () => new AppError('NOT_FOUND', 404),
  csrf: () => new AppError('CSRF_INVALID', 403),
  origin: () => new AppError('ORIGIN_REJECTED', 403),
  rateLimited: () => new AppError('RATE_LIMITED', 429),
  otpDeliveryUnavailable: () => new AppError('OTP_DELIVERY_UNAVAILABLE', 503),
  invalidTransition: () => new AppError('INVALID_TRANSITION', 409),
  conflict: () => new AppError('CONFLICT', 409),
  pushbackLimitReached: () => new AppError('PUSHBACK_LIMIT_REACHED', 409),
  pushbackWindowClosed: () => new AppError('PUSHBACK_WINDOW_CLOSED', 409),
};
