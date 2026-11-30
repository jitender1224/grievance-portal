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
    if (!result.success) {
      return next(
        Errors.validation(
          result.error.issues.map((i) => ({
            path: i.path.join('.') || '(root)',
            issue: i.code === 'custom' || /^[A-Z_]+$/.test(i.message) ? i.message : i.code,
          })),
        ),
      );
    }
    req.body = result.data;
    next();
  };
}
