import type { RequestHandler } from 'express';
import multer from 'multer';
import { AppError, Errors } from '../lib/errors.js';

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

/**
 * Optional single-file multipart parser (DESIGN.md section 5, F2, plan 03 H3). Memory storage with hard limits, so an
 * oversized file is cut off by the parser, not after buffering. JSON requests pass straight through.
 * Field values are plain strings; the route still runs operator rejection and the strict Zod schema afterwards.
 */
export function optionalSingleUpload(field: string): RequestHandler {
  const parser = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 8, parts: 9, fieldSize: 8 * 1024, fieldNameSize: 64 },
  }).single(field);

  return (req, res, next) => {
    if (!req.is('multipart/form-data')) return next();
    parser(req, res, (err: unknown) => {
      if (!err) return next();
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') return next(new AppError('PAYLOAD_TOO_LARGE', 413));
        return next(Errors.validation([{ path: err.field ?? field, issue: err.code }]));
      }
      return next(Errors.invalidInput());
    });
  };
}
