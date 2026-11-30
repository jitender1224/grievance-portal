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

/** Deep-masks every string in a log object. Non-plain objects (errors) keep message/stack masked. */
export function maskDeep(value: unknown, depth = 0): unknown {
  if (depth > 8) return '[depth-limit]';
  if (typeof value === 'string') return maskMobilesInText(value);
  if (Array.isArray(value)) return value.map((v) => maskDeep(v, depth + 1));
  if (value instanceof Error) {
    return { type: value.name, message: maskMobilesInText(value.message), stack: maskMobilesInText(value.stack ?? '') };
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = maskDeep(v, depth + 1);
    return out;
  }
  return value;
}
