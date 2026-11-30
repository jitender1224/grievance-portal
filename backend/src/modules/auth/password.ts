import { readFileSync } from 'node:fs';
import argon2 from 'argon2';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, type Role } from '@grievance/shared';

/** OWASP minimum argon2id parameters (P9). Stored in the hash, so they can be raised later. */
const ARGON2_OPTIONS = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

const normalise = (password: string): string => password.normalize('NFKC');

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(normalise(password), ARGON2_OPTIONS);
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, normalise(password));
  } catch {
    return false;
  }
}

export function needsRehash(hash: string): boolean {
  return argon2.needsRehash(hash, ARGON2_OPTIONS);
}

let dummyHash: Promise<string> | undefined;
/** Burns the same time as a real verify, so unknown or locked accounts are not distinguishable by timing (P3). */
export async function verifyDummy(password: string): Promise<void> {
  dummyHash ??= argon2.hash('dummy-password-for-timing-only', ARGON2_OPTIONS);
  await verifyPassword(await dummyHash, password);
}

/** Bundled list of common/breached passwords of 12+ chars (SecLists NCSC 100k, lower-cased). */
const COMMON_PASSWORDS: ReadonlySet<string> = new Set(
  readFileSync(new URL('./data/common-passwords.txt', import.meta.url), 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean),
);

/** Server-side password policy (P9). Returns true when the password is acceptable. */
export function meetsPasswordPolicy(password: string, ctx: { role: Role; mobile: string; name: string }): boolean {
  const pw = normalise(password);
  const length = [...pw].length;
  if (length < PASSWORD_MIN_LENGTH[ctx.role] || length > PASSWORD_MAX_LENGTH) return false;
  const lower = pw.toLowerCase();
  if (COMMON_PASSWORDS.has(lower)) return false;
  const digits = ctx.mobile.replace(/\D/g, '').slice(-10);
  if (digits.length === 10 && pw.replace(/\D/g, '').includes(digits)) return false;
  const nameParts = normalise(ctx.name)
    .toLowerCase()
    .split(/\s+/)
    .filter((p) => [...p].length >= 3);
  if (nameParts.some((p) => lower.includes(p))) return false;
  return true;
}
