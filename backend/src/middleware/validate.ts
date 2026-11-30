import type { RequestHandler } from 'express';
import type { z } from 'zod';
import { Errors } from '../lib/errors.js';

/**
 * Parses req.body with a strict Zod schema (S1) and replaces it with the typed result.
 * Field issues expose only the path and a code - never the submitted value.
 */
export function validateBody<S extends z.ZodType>(schema: S): RequestHandler {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body ?? {});
    if (!result.success) return next(toValidationError(result.error));
    req.body = result.data;
    next();
  };
}

/** Same as validateBody for the query string (S1). Express 5 exposes `req.query` as a getter, so it is shadowed. */
export function validateQuery<S extends z.ZodType>(schema: S): RequestHandler {
  return (req, _res, next) => {
    const result = schema.safeParse(req.query ?? {});
    if (!result.success) return next(toValidationError(result.error));
    Object.defineProperty(req, 'query', { value: result.data, writable: false, enumerable: true, configurable: true });
    next();
  };
}

/** Same as validateBody for route params (S1). */
export function validateParams<S extends z.ZodType>(schema: S): RequestHandler {
  return (req, _res, next) => {
    const result = schema.safeParse(req.params ?? {});
    if (!result.success) return next(toValidationError(result.error));
    req.params = result.data as typeof req.params;
    next();
  };
}

function toValidationError(error: z.ZodError) {
  return Errors.validation(
    error.issues.map((i) => ({
      path: i.path.join('.') || '(root)',
      issue: i.code === 'custom' || /^[A-Z_]+$/.test(i.message) ? i.message : i.code,
    })),
  );
}
