import type { RequestHandler } from 'express';
import { Errors } from '../lib/errors.js';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function hasUnsafeKey(value: unknown, depth = 0): boolean {
  if (depth > 20) return true;
  if (Array.isArray(value)) return value.some((v) => hasUnsafeKey(v, depth + 1));
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) {
      if (key.startsWith('$') || key.includes('.') || FORBIDDEN_KEYS.has(key)) return true;
      if (hasUnsafeKey((value as Record<string, unknown>)[key], depth + 1)) return true;
    }
  }
  return false;
}

/**
 * Rejects (does not silently strip) any `$`-prefixed, dotted or prototype key in body or query
 * before it can reach Mongoose (S2). Rejecting makes attacks visible and keeps semantics simple.
 */
export const rejectOperatorKeys: RequestHandler = (req, _res, next) => {
  if (hasUnsafeKey(req.body) || hasUnsafeKey(req.query)) return next(Errors.invalidInput());
  next();
};
