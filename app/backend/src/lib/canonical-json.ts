import mongoose from 'mongoose';

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

/**
 * Deterministic JSON for hashing (hash chain, DESIGN.md section 3 layer 4): keys sorted, ObjectIds as hex,
 * Dates as ISO strings, `undefined` and `null` members omitted so a stored-then-read document hashes the same.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(normalize(value));
}

function normalize(value: unknown): Json {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof mongoose.Types.ObjectId) return value.toHexString();
  if (Array.isArray(value)) return value.map(normalize);
  if (typeof value === 'object') {
    const out: Record<string, Json> = {};
    for (const key of Object.keys(value).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v === undefined || v === null) continue;
      out[key] = normalize(v);
    }
    return out;
  }
  if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('canonicalJson: non-finite number');
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  throw new Error(`canonicalJson: unsupported type ${typeof value}`);
}
