import { MAX_LOGIN_ATTEMPTS } from '@grievance/shared';
import type { Express } from 'express';
import { describe, expect, it } from 'vitest';
import { UserModel } from '../src/modules/users/user.model.js';
import { MINUTE, TestClient, buildApp, createUser, setCookies, useTestDb } from './helpers.js';

useTestDb();

const WRONG = 'definitely-wrong-password';

async function attempt(app: Express, mobile: string, password: string) {
  return new TestClient(app).post('/api/auth/login', { mobile, password });
}

describe('lockout (A4, P3)', () => {
  it('locks the account after 6 consecutive failed logins (limit is MAX_LOGIN_ATTEMPTS = 5)', async () => {
    expect(MAX_LOGIN_ATTEMPTS).toBe(5);
    const { app, clock } = buildApp();
    const user = await createUser('CITIZEN');

    const bodies = [];
    for (let i = 1; i <= 6; i += 1) {
      const res = await attempt(app, user.mobile, WRONG);
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
      bodies.push({ ...res.body.error, requestId: undefined });
      if (i === MAX_LOGIN_ATTEMPTS) {
        const locked = await UserModel.findById(user.id).lean();
        expect(locked?.failedLoginCount).toBe(5);
        expect(locked?.lockedUntil?.getTime()).toBe(clock.now().getTime() + 15 * MINUTE);
      }
    }
    // Every failure, including the one hitting a locked account, looks the same.
    expect(new Set(bodies.map((b) => JSON.stringify(b))).size).toBe(1);

    // The 6th attempt did not extend the lock.
    const after6 = await UserModel.findById(user.id).lean();
    expect(after6?.lockedUntil?.getTime()).toBe(clock.now().getTime() + 15 * MINUTE);

    // Even the correct password is refused while locked, with the same response and no cookies.
    const correct = await attempt(app, user.mobile, user.password);
    expect(correct.status).toBe(401);
    expect({ ...correct.body.error, requestId: undefined }).toEqual(bodies[0]);
    expect(setCookies(correct).map((c) => c.name)).not.toContain('__Host-access');
  });

  it('unlocks automatically after 15 minutes and resets the counter', async () => {
    const { app, clock } = buildApp();
    const user = await createUser('CITIZEN');
    for (let i = 0; i < MAX_LOGIN_ATTEMPTS; i += 1) await attempt(app, user.mobile, WRONG);

    clock.advance(15 * MINUTE - 1000);
    expect((await attempt(app, user.mobile, user.password)).status).toBe(401);

    clock.advance(2000);
    const ok = await attempt(app, user.mobile, user.password);
    expect(ok.status).toBe(200);
    const doc = await UserModel.findById(user.id).lean();
    expect(doc?.failedLoginCount).toBe(0);
    expect(doc?.lockedUntil).toBeNull();
  });

  it('counts consecutive failures only: a success resets the counter', async () => {
    const { app } = buildApp();
    const user = await createUser('CITIZEN');
    for (let i = 0; i < MAX_LOGIN_ATTEMPTS - 1; i += 1) await attempt(app, user.mobile, WRONG);
    expect((await attempt(app, user.mobile, user.password)).status).toBe(200);
    for (let i = 0; i < MAX_LOGIN_ATTEMPTS - 1; i += 1) await attempt(app, user.mobile, WRONG);
    expect((await attempt(app, user.mobile, user.password)).status).toBe(200);
  });

  it('cannot be raced past the limit with parallel guesses', async () => {
    const { app } = buildApp();
    const user = await createUser('CITIZEN');
    await Promise.all(Array.from({ length: 8 }, () => attempt(app, user.mobile, WRONG)));
    const doc = await UserModel.findById(user.id).lean();
    expect(doc?.lockedUntil).not.toBeNull();
    expect((await attempt(app, user.mobile, user.password)).status).toBe(401);
  });

  it('applies to staff accounts too', async () => {
    const { app } = buildApp();
    const admin = await createUser('ADMIN');
    for (let i = 0; i < MAX_LOGIN_ATTEMPTS; i += 1) await attempt(app, admin.mobile, WRONG);
    expect((await attempt(app, admin.mobile, admin.password)).status).toBe(401);
  });
});
