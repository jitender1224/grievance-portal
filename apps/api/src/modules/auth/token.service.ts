import { createHash, randomBytes, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import type { Role } from '@grievance/shared';
import type { AppDeps } from '../../app.js';
import type { User } from '../users/user.repository.js';
import { ACCESS_TOKEN_TTL_MS, signAccessToken, verifyAccessToken } from './access-token.js';
import { refreshTokenRepository, sessionRepository } from './auth.repository.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
export const REFRESH_GRACE_MS = 10_000;

/** Session lifetimes per role (P2): citizens 7 d sliding / 30 d absolute, staff 1 d sliding / 8 h absolute. */
const LIFETIMES: Record<Role, { slidingMs: number; absoluteMs: number }> = {
  CITIZEN: { slidingMs: 7 * DAY, absoluteMs: 30 * DAY },
  OFFICER: { slidingMs: 1 * DAY, absoluteMs: 8 * HOUR },
  ADMIN: { slidingMs: 1 * DAY, absoluteMs: 8 * HOUR },
};

export interface AuthContext {
  userId: string;
  role: Role;
  departmentId: string | null;
  familyId: string;
  mustChangePassword: boolean;
}

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  /** Cookie lifetimes. The access cookie lives as long as the refresh token; the JWT inside expires in 15 min. */
  cookieMaxAgeMs: number;
}

const hashToken = (raw: string): string => createHash('sha256').update(raw).digest('hex');

export function createTokenService(deps: AppDeps) {
  const now = () => deps.clock.now();

  async function issuePair(
    session: { familyId: string; userId: mongoose.Types.ObjectId; role: Role; departmentId: string | null; absoluteExpiresAt: Date },
    jti: string,
  ): Promise<IssuedTokens> {
    const t = now();
    const { slidingMs } = LIFETIMES[session.role];
    const refreshExpires = new Date(Math.min(t.getTime() + slidingMs, session.absoluteExpiresAt.getTime()));
    const refreshToken = randomBytes(32).toString('base64url');
    await refreshTokenRepository.create({
      tokenHash: hashToken(refreshToken),
      familyId: session.familyId,
      userId: session.userId,
      expiresAt: refreshExpires,
    });
    const accessTtl = Math.min(ACCESS_TOKEN_TTL_MS, session.absoluteExpiresAt.getTime() - t.getTime());
    const accessToken = signAccessToken(
      deps.config.jwtAccessSecret,
      { sub: session.userId.toString(), role: session.role, dep: session.departmentId, fam: session.familyId, jti },
      t,
      accessTtl,
    );
    return { accessToken, refreshToken, cookieMaxAgeMs: refreshExpires.getTime() - t.getTime() };
  }

  return {
    async createSession(user: User): Promise<IssuedTokens> {
      const t = now();
      const role = user.role as Role;
      const familyId = randomUUID();
      const jti = randomUUID();
      const absoluteExpiresAt = new Date(t.getTime() + LIFETIMES[role].absoluteMs);
      const departmentId = user.departmentId ? user.departmentId.toString() : null;
      await sessionRepository.create({
        _id: familyId,
        userId: user._id,
        role,
        departmentId: user.departmentId ?? null,
        mustChangePassword: user.mustChangePassword,
        currentJti: jti,
        previousJti: null,
        previousJtiValidUntil: null,
        absoluteExpiresAt,
        revokedAt: null,
        createdAt: t,
      });
      return issuePair({ familyId, userId: user._id, role, departmentId, absoluteExpiresAt }, jti);
    },

    /**
     * Rotation with reuse detection (A3). A used token is accepted once more inside the 10 s grace
     * (parallel tabs); any other reuse revokes the whole family.
     */
    async rotate(rawRefresh: string | undefined): Promise<IssuedTokens | null> {
      if (!rawRefresh) return null;
      const t = now();
      const token = await refreshTokenRepository.findByHash(hashToken(rawRefresh));
      if (!token) return null;
      const session = await sessionRepository.findActive(token.familyId);
      if (!session || session.absoluteExpiresAt <= t) return null;

      const reuse = async (reason: string) => {
        await sessionRepository.revoke(token.familyId, t);
        deps.logger.warn({ event: 'refresh_reuse_detected', reason, userId: token.userId.toString() }, 'refresh token reuse - family revoked');
        return null;
      };

      if (token.revokedAt) return reuse('revoked');
      if (token.expiresAt <= t) return null;
      const firstUse = !token.usedAt && (await refreshTokenRepository.markUsed(token._id, t, new Date(t.getTime() + REFRESH_GRACE_MS)));
      if (!firstUse && !(await refreshTokenRepository.consumeGrace(token._id, t))) return reuse('used');

      const newJti = randomUUID();
      await sessionRepository.rotateJti(session._id, session.currentJti, newJti, new Date(t.getTime() + REFRESH_GRACE_MS));
      return issuePair(
        {
          familyId: session._id,
          userId: session.userId,
          role: session.role as Role,
          departmentId: session.departmentId ? session.departmentId.toString() : null,
          absoluteExpiresAt: session.absoluteExpiresAt,
        },
        newJti,
      );
    },

    /** Signature + expiry + one indexed session lookup (P2 amended): logout and rotation take effect at once. */
    async authenticate(accessToken: string | undefined): Promise<AuthContext | null> {
      const t = now();
      const claims = verifyAccessToken(deps.config.jwtAccessSecret, accessToken, t);
      if (!claims) return null;
      const session = await sessionRepository.findActive(claims.fam);
      if (!session || session.absoluteExpiresAt <= t) return null;
      if (session.userId.toString() !== claims.sub || session.role !== claims.role) return null;
      const jtiOk =
        claims.jti === session.currentJti ||
        (claims.jti === session.previousJti && session.previousJtiValidUntil != null && session.previousJtiValidUntil > t);
      if (!jtiOk) return null;
      return {
        userId: claims.sub,
        role: session.role as Role,
        departmentId: session.departmentId ? session.departmentId.toString() : null,
        familyId: session._id,
        mustChangePassword: session.mustChangePassword,
      };
    },

    /** Finds the family from either cookie (an expired access JWT still identifies it) and revokes it. */
    async revokeFromCookies(accessToken: string | undefined, rawRefresh: string | undefined): Promise<void> {
      const t = now();
      const claims = verifyAccessToken(deps.config.jwtAccessSecret, accessToken, t, { ignoreExpiration: true });
      let familyId = claims?.fam;
      if (!familyId && rawRefresh) familyId = (await refreshTokenRepository.findByHash(hashToken(rawRefresh)))?.familyId;
      if (familyId) await sessionRepository.revoke(familyId, t);
    },

    async revokeAllForUser(userId: mongoose.Types.ObjectId): Promise<void> {
      await sessionRepository.revokeAllForUser(userId, now());
    },
  };
}

export type TokenService = ReturnType<typeof createTokenService>;
