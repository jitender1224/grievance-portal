import type { TFunction } from 'i18next';
import type { z } from 'zod';
import { ApiError } from '../api/client';

export type FieldErrors = Record<string, string>;

/** Zod issues -> translated, per-field messages (shared schemas, so client and server agree). */
export function zodFieldErrors(error: z.ZodError, t: TFunction): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const path = String(issue.path[0] ?? 'form');
    if (out[path]) continue;
    const i = issue as { code: string; minimum?: number | bigint; maximum?: number | bigint; input?: unknown };
    if (i.code === 'too_small') out[path] = i.input === undefined || i.input === '' ? t('validation.required') : t('validation.tooShort', { min: Number(i.minimum) });
    else if (i.code === 'too_big') out[path] = t('validation.tooLong', { max: Number(i.maximum) });
    else if (i.code === 'invalid_type' && (i.input === undefined || i.input === '')) out[path] = t('validation.required');
    else out[path] = t(`validation.field.${path}`, { defaultValue: t('validation.invalid') });
  }
  return out;
}

/** Server-side field issues -> messages; the rest becomes a form-level error with the request id. */
export function apiErrorState(err: unknown, t: TFunction): { form: string; requestId?: string; fields: FieldErrors } {
  if (err instanceof ApiError) {
    const fields: FieldErrors = {};
    for (const f of err.fields ?? []) fields[f.path.split('.')[0]!] = t(`validation.field.${f.path.split('.')[0]}`, { defaultValue: t('validation.invalid') });
    return { form: err.message, requestId: err.requestId, fields };
  }
  return { form: t('errors.generic'), fields: {} };
}
