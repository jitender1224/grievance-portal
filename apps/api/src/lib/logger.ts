import type { Writable } from 'node:stream';
import { pino, type Logger } from 'pino';
import { maskDeep, maskMobilesInText } from './mask.js';

export type { Logger };

/** Keys whose values are never written, whatever the nesting (A1, A5, standing rule 4). */
const REDACT_PATHS = [
  'password',
  'newPassword',
  'currentPassword',
  'passwordHash',
  'code',
  'otp',
  'token',
  'csrfToken',
  'cookie',
  'authorization',
  '*.password',
  '*.newPassword',
  '*.currentPassword',
  '*.passwordHash',
  '*.code',
  '*.otp',
  '*.token',
  '*.csrfToken',
  '*.cookie',
  '*.authorization',
  'req.headers',
  'res.headers',
];

export function createLogger(opts: { level: string; destination?: Writable }): Logger {
  return pino(
    {
      level: opts.level,
      base: undefined,
      timestamp: pino.stdTimeFunctions.isoTime,
      redact: { paths: REDACT_PATHS, censor: '[redacted]' },
      formatters: {
        // Mask mobiles anywhere in structured fields (P4).
        log: (obj) => maskDeep(obj) as Record<string, unknown>,
      },
      hooks: {
        // Mask mobiles in the message string too.
        logMethod(args, method) {
          const masked = args.map((a) => (typeof a === 'string' ? maskMobilesInText(a) : a)) as typeof args;
          method.apply(this, masked);
        },
      },
    },
    opts.destination ?? process.stdout,
  );
}
