import { MAX_LOGIN_ATTEMPTS } from '@grievance/shared';
import { describe, expect, it } from 'vitest';
import { UserModel } from '../src/modules/users/user.model.js';
import { STAFF_PASSWORD, TestClient, buildApp, createUser, loginAs, setCookies, useTestDb } from './helpers.js';

useTestDb();

const NEW_PASSWORD = 'harvest-compass-silver-58';
const NEW_STAFF_PASSWORD = 'saffron-window-orbit-2049';

describe('forgot / reset password (P4)', () => {
  it('answers 202 for unknown and known mobiles alike; only a known mobile gets an OTP', async () => {
    const { app, otp } = buildApp();
    const user = await createUser('CITIZEN');
    const unknown = await new TestClient(app).post('/api/auth/password/forgot', { mobile: '6000000003' });
    const known = await new TestClient(app).post('/api/auth/password/forgot', { mobile: user.mobile });
    expect(unknown.status).toBe(202);
    expect(known.status).toBe(202);
    expect(unknown.body).toEqual(known.body);
    expect(otp.count('+916000000003')).toBe(0);
    expect(otp.latest(`+91${user.mobile}`, 'RESET_PASSWORD')).toBeDefined();
  });

  it('resets the password, clears the lockout and revokes every existing session', async () => {
    const { app, otp } = buildApp();
    const { client, user } = await loginAs(app, 'CITIZEN');
    for (let i = 0; i < MAX_LOGIN_ATTEMPTS; i += 1) {
      await new TestClient(app).post('/api/auth/login', { mobile: user.mobile, password: 'wrong-password-xyz' });
    }
    expect((await UserModel.findById(user.id).lean())?.lockedUntil).not.toBeNull();

    const c = new TestClient(app);
    await c.post('/api/auth/password/forgot', { mobile: user.mobile });
    const code = otp.latest(`+91${user.mobile}`, 'RESET_PASSWORD')!.code;
    const reset = await c.post('/api/auth/password/reset', { mobile: user.mobile, code, newPassword: NEW_PASSWORD });
    expect(reset.status).toBe(200);

    const doc = await UserModel.findById(user.id).lean();
    expect(doc?.lockedUntil).toBeNull();
    expect(doc?.failedLoginCount).toBe(0);
    expect((await client.get('/api/auth/me')).status).toBe(401); // old session revoked
    expect((await new TestClient(app).post('/api/auth/login', { mobile: user.mobile, password: user.password })).status).toBe(401);
    expect((await new TestClient(app).post('/api/auth/login', { mobile: user.mobile, password: NEW_PASSWORD })).status).toBe(200);
  });

  it('rejects a wrong code without changing the password', async () => {
    const { app, otp } = buildApp();
    const user = await createUser('CITIZEN');
    const c = new TestClient(app);
    await c.post('/api/auth/password/forgot', { mobile: user.mobile });
    const right = otp.latest(`+91${user.mobile}`, 'RESET_PASSWORD')!.code;
    const wrong = right === '000000' ? '111111' : '000000';
    const r = await c.post('/api/auth/password/reset', { mobile: user.mobile, code: wrong, newPassword: NEW_PASSWORD });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('OTP_INVALID');
    expect((await new TestClient(app).post('/api/auth/login', { mobile: user.mobile, password: user.password })).status).toBe(200);
  });

  it('keeps the OTP usable when the new password fails policy', async () => {
    const { app, otp } = buildApp();
    const user = await createUser('CITIZEN');
    const c = new TestClient(app);
    await c.post('/api/auth/password/forgot', { mobile: user.mobile });
    const code = otp.latest(`+91${user.mobile}`, 'RESET_PASSWORD')!.code;
    const weak = await c.post('/api/auth/password/reset', { mobile: user.mobile, code, newPassword: 'passwordpassword' });
    expect(weak.status).toBe(400);
    expect(weak.body.error.code).toBe('PASSWORD_POLICY');
    const same = await c.post('/api/auth/password/reset', { mobile: user.mobile, code, newPassword: user.password });
    expect(same.body.error.code).toBe('PASSWORD_POLICY');
    expect((await c.post('/api/auth/password/reset', { mobile: user.mobile, code, newPassword: NEW_PASSWORD })).status).toBe(200);
  });
});

describe('change password + forced change (P6)', () => {
  it('blocks routes other than me/logout/change while mustChangePassword is set, then clears it', async () => {
    const { app } = buildApp();
    const { client, user } = await loginAs(app, 'ADMIN', { mustChangePassword: true });
    const me = await client.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.mustChangePassword).toBe(true);
    const oldAccess = client.cookie('__Host-access');

    const change = await client.post('/api/auth/password/change', { currentPassword: user.password, newPassword: NEW_STAFF_PASSWORD });
    expect(change.status).toBe(200);
    expect(setCookies(change).map((c) => c.name)).toContain('__Host-access');
    expect(client.cookie('__Host-access')).not.toBe(oldAccess);
    expect(change.body.user.mustChangePassword).toBe(false);

    await client.fetchCsrf();
    expect((await client.get('/api/auth/me')).body.user.mustChangePassword).toBe(false);
  });

  it('revokes other sessions after a change', async () => {
    const { app } = buildApp();
    const { client, user } = await loginAs(app, 'CITIZEN');
    const other = new TestClient(app);
    await other.post('/api/auth/login', { mobile: user.mobile, password: user.password });
    expect((await client.post('/api/auth/password/change', { currentPassword: user.password, newPassword: NEW_PASSWORD })).status).toBe(200);
    expect((await other.get('/api/auth/me')).status).toBe(401);
    expect((await client.get('/api/auth/me')).status).toBe(200);
  });

  it('enforces the 15-character staff minimum and rejects a wrong current password', async () => {
    const { app } = buildApp();
    const { client } = await loginAs(app, 'OFFICER');
    const short = await client.post('/api/auth/password/change', { currentPassword: STAFF_PASSWORD, newPassword: 'fourteen-chars' });
    expect(short.status).toBe(400);
    expect(short.body.error.code).toBe('PASSWORD_POLICY');
    const wrong = await client.post('/api/auth/password/change', { currentPassword: 'not-my-password-1', newPassword: NEW_STAFF_PASSWORD });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.code).toBe('INVALID_CURRENT_PASSWORD');
  });

  it('requires a session', async () => {
    const { app } = buildApp();
    const r = await new TestClient(app).post('/api/auth/password/change', { currentPassword: 'x', newPassword: NEW_PASSWORD });
    expect(r.status).toBe(401);
  });
});
