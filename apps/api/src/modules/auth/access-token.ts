import jwt from 'jsonwebtoken';
import type { Role } from '@grievance/shared';

export const ACCESS_TOKEN_TTL_MS = 15 * 60_000;

export interface AccessClaims {
  sub: string;
  role: Role;
  dep: string | null;
  fam: string;
  jti: string;
  iat: number;
  exp: number;
}

export function signAccessToken(
  secret: string,
  claims: Omit<AccessClaims, 'iat' | 'exp'>,
  now: Date,
  ttlMs = ACCESS_TOKEN_TTL_MS,
): string {
  const iat = Math.floor(now.getTime() / 1000);
  return jwt.sign({ ...claims, iat, exp: iat + Math.floor(ttlMs / 1000) }, secret, { algorithm: 'HS256' });
}

/** Verifies signature (HS256 only) and expiry against the injected clock. Returns null when invalid. */
export function verifyAccessToken(
  secret: string,
  token: string | undefined,
  now: Date,
  opts: { ignoreExpiration?: boolean } = {},
): AccessClaims | null {
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, secret, {
      algorithms: ['HS256'],
      clockTimestamp: Math.floor(now.getTime() / 1000),
      ignoreExpiration: opts.ignoreExpiration ?? false,
    });
    if (typeof decoded !== 'object' || typeof decoded.fam !== 'string' || typeof decoded.sub !== 'string') return null;
    return decoded as AccessClaims;
  } catch {
    return null;
  }
}
