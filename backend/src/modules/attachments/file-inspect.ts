import { createHash } from 'node:crypto';
import { fileTypeFromBuffer } from 'file-type';
import sharp from 'sharp';
import { AppError } from '../../lib/errors.js';

/** Allow-list (DESIGN.md section 5, F1). Decided from the bytes only; filename and client Content-Type are ignored. */
export const ALLOWED_MIME = ['application/pdf', 'image/jpeg', 'image/png'] as const;
export type AllowedMime = (typeof ALLOWED_MIME)[number];

const MAX_INPUT_PIXELS = 40_000_000;
const unsupported = () => new AppError('UNSUPPORTED_FILE_TYPE', 400);

export interface InspectedFile {
  data: Buffer;
  mime: AllowedMime;
  size: number;
  sha256: string;
  originalName: string;
}

/** Display name only (H5): last path segment, no control characters, NFC, at most 120 characters. */
export function sanitizeFilename(raw: string): string {
  const last = raw.replace(/\\/g, '/').split('/').filter(Boolean).pop() ?? '';
  // eslint-disable-next-line no-control-regex -- stripping control characters is the point
  const clean = last.replace(/[\u0000-\u001f\u007f]/g, '').normalize('NFC').trim().slice(0, 120);
  return clean === '' || clean === '.' || clean === '..' ? 'attachment' : clean;
}

/**
 * Detects the real type from magic bytes, refuses anything off the allow-list, and re-encodes images with sharp,
 * which drops EXIF/GPS metadata (DPDP). PDFs are kept as uploaded and are only ever served as sandboxed downloads.
 */
export async function inspectUpload(buffer: Buffer, filename: string): Promise<InspectedFile> {
  if (buffer.length === 0) throw unsupported();
  const detected = await fileTypeFromBuffer(buffer);
  if (!detected || !(ALLOWED_MIME as readonly string[]).includes(detected.mime)) throw unsupported();
  const mime = detected.mime as AllowedMime;

  let data = buffer;
  if (mime !== 'application/pdf') {
    try {
      const img = sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' }).rotate(); // apply orientation, then drop metadata
      data = mime === 'image/png' ? await img.png().toBuffer() : await img.jpeg({ quality: 90 }).toBuffer();
    } catch {
      throw unsupported();
    }
    const again = await fileTypeFromBuffer(data);
    if (again?.mime !== mime) throw unsupported();
  }
  return {
    data,
    mime,
    size: data.length,
    sha256: createHash('sha256').update(data).digest('hex'),
    originalName: sanitizeFilename(filename),
  };
}
