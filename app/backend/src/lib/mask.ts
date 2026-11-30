/**
 * PII masking for logs (standing rule P4).
 * Any Indian mobile number - bare 10 digits, +91, 91 or 0 prefixed, URL-encoded + - becomes XXXXXX + last 4.
 */
const MOBILE_IN_TEXT = /(?<!\d)(?:(?:\+|%2B)?91[\s-]?|0)?([6-9]\d{5})(\d{4})(?!\d)/gi;

export function maskMobile(mobile: string): string {
  const digits = mobile.replace(/\D/g, '');
  return `XXXXXX${digits.slice(-4)}`;
}

export function maskMobilesInText(text: string): string {
  return text.replace(MOBILE_IN_TEXT, (_m, _head: string, tail: string) => `XXXXXX${tail}`);
}

const isPlainObject = (v: object) => {
  const proto = Object.getPrototypeOf(v) as unknown;
  return proto === Object.prototype || proto === null;
};

/**
 * Masks mobiles in every string of a log object's plain data (objects, arrays, strings, errors). Binary data is summarised,
 * and other class instances (raw req/res from pino-http, ObjectIds, Dates) are returned untouched for pino's serializers,
 * which keep only safe fields and mask the URL. Walking those instances cost seconds per upload (event-loop DoS).
 */
export function maskDeep(value: unknown, depth = 0): unknown {
  if (depth > 8) return '[depth-limit]';
  if (typeof value === 'string') return maskMobilesInText(value);
  if (ArrayBuffer.isView(value)) return `[binary ${value.byteLength} bytes]`;
  if (value instanceof ArrayBuffer) return `[binary ${value.byteLength} bytes]`;
  if (Array.isArray(value)) return value.map((v) => maskDeep(v, depth + 1));
  if (value instanceof Error) {
    return { type: value.name, message: maskMobilesInText(value.message), stack: maskMobilesInText(value.stack ?? '') };
  }
  if (value && typeof value === 'object') {
    if (!isPlainObject(value)) return value;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = maskDeep(v, depth + 1);
    return out;
  }
  return value;
}
