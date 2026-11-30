import type { ErrorRequestHandler, Request, RequestHandler } from 'express';
import { ERROR_MESSAGES, type ErrorCode, type Language } from '@grievance/shared';
import type { AppConfig } from '../config/env.js';
import { AppError, Errors } from '../lib/errors.js';
import type { Logger } from '../lib/logger.js';

export function languageOf(req: Request): Language {
  return /^hi\b/i.test(req.get('accept-language') ?? '') ? 'hi' : 'en';
}

function toAppError(err: unknown): AppError | null {
  if (err instanceof AppError) return err;
  const e = err as { type?: string; status?: number } | null;
  if (e?.type === 'entity.too.large' || e?.status === 413) return new AppError('PAYLOAD_TOO_LARGE', 413);
  if (e?.type === 'entity.parse.failed' || e?.type === 'encoding.unsupported' || e?.type === 'charset.unsupported') {
    return Errors.invalidInput();
  }
  return null;
}

export const notFound: RequestHandler = (_req, _res, next) => next(Errors.notFound());

/**
 * Central error handler (S9): known errors map to a code + localised generic message;
 * anything else becomes INTERNAL_ERROR. Details go only to the server log.
 */
export function errorHandler(deps: { config: AppConfig; logger: Logger }): ErrorRequestHandler {
  return (err, req, res, _next) => {
    const known = toAppError(err);
    const code: ErrorCode = known?.code ?? 'INTERNAL_ERROR';
    const status = known?.status ?? 500;
    const requestId = (req as { id?: string }).id ?? 'unknown';

    if (status >= 500) deps.logger.error({ err, requestId, errorCode: code }, 'request failed');
    else deps.logger.info({ requestId, errorCode: code, status }, 'request rejected');

    if (res.headersSent) return;
    res.status(status).json({
      error: {
        code,
        message: ERROR_MESSAGES[languageOf(req)][code],
        requestId,
        // Field issues carry only the path and a code, never the submitted value.
        ...(known?.fields ? { fields: known.fields } : {}),
      },
    });
  };
}
