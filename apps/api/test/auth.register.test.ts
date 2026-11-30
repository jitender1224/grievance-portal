import { CONSENT_VERSION } from '@grievance/shared';
import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import { UserModel } from '../src/modules/users/user.model.js';
import { MINUTE, STRONG_PASSWORD, TestClient, buildApp, createUser, fakeMobile, useTestDb } from './helpers.js';

useTestDb();

const SECOND = 1000;
const consent = { accepted: true, version: CONSENT_VERSION };

function registration(mobile: string, overrides: Record<string, unknown> = {}) {
  return { name: 'Asha Verma', mobile, password: STRONG_PASSWORD, preferredLanguage: 'hi', consent, ...overrides };
}

describe('register (P1-P3, P6)', () => {
  it('creates an unverified citizen with consent, sends a VERIFY_MOBILE OTP and answers 202', async () => {
    const { app, otp, clock } = buildApp();
    const mobile = fakeMobile();
    const res = await new TestClient(app).post('/api/auth/register', registration(mobile));
    expect(res.status).toBe(202);
    expect(res.body).toEqual({ status: 'ACCEPTED' });

    const user = await UserModel.findOne({ mobile: `+91${mobile}` }).lean();
    expect(user).toMatchObject({ role: 'CITIZEN', mobileVerified: false, preferredLanguage: 'hi' });
    expect(user?.consent?.version).toBe(CONSENT_VERSION);
    expect(user?.consent?.acceptedAt.getTime()).toBe(clock.now().getTime());
    expect(user?.pendingExpiresAt?.getTime()).toBe(clock.now().getTime() + 24 * 60 * MINUTE);
    expect(user?.passwordHash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(JSON.stringify(user)).not.toContain(STRONG_PASSWORD);
    expect(otp.latest(`+91${mobile}`, 'VERIFY_MOBILE')?.code).toMatch(/^\d{6}$/);
  });

  it.each([
    ['a role field', { role: 'ADMIN' }],
    ['an Aadhaar field', { aadhaar: '123412341234' }],
    ['an address field', { address: '12 MG Road' }],
    ['consent not accepted', { consent: { accepted: false, version: CONSENT_VERSION } }],
    ['missing consent', { consent: undefined }],
  ])('rejects %s with 400', async (_label, extra) => {
    const { app } = buildApp();
    const mobile = fakeMobile();
    const res = await new TestClient(app).post('/api/auth/register', registration(mobile, extra));
    expect(res.status).toBe(400);
    expect(await UserModel.countDocuments({ mobile: `+91${mobile}` })).toBe(0);
  });

  it('rejects an outdated consent version', async () => {
    const { app } = buildApp();
    const res = await new TestClient(app).post(
      '/api/auth/register',
      registration(fakeMobile(), { consent: { accepted: true, version: 'v-old' } }),
    );
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
  });

  it.each([
    ['too short (11)', 'short-pass1', 'VALIDATION_FAILED'],
    ['too long (65)', 'x'.repeat(65), 'VALIDATION_FAILED'],
    ['on the common-password list', 'passwordpassword', 'PASSWORD_POLICY'],
    ['common password in other case', 'QwertyuiopASDFGHJKL', 'PASSWORD_POLICY'],
    ['containing the mobile number', 'MOBILE-mine-ok', 'PASSWORD_POLICY'],
    ['containing the name', 'asha-is-my-secret', 'PASSWORD_POLICY'],
  ])('rejects a password %s', async (_label, password, code) => {
    const { app } = buildApp();
    const mobile = fakeMobile();
    const pw = password.replace('MOBILE', mobile);
    const res = await new TestClient(app).post('/api/auth/register', registration(mobile, { password: pw }));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe(code);
  });

  it('accepts a Devanagari passphrase with spaces', async () => {
    const { app } = buildApp();
    const res = await new TestClient(app).post(
      '/api/auth/register',
      registration(fakeMobile(), { password: 'मेरा घर नदी के पास है' }),
    );
    expect(res.status).toBe(202);
  });

  it('answers 202 for an already-verified mobile without sending an OTP or changing the account', async () => {
    const { app, otp } = buildApp();
    const existing = await createUser('CITIZEN');
    const before = await UserModel.findById(existing.id).lean();
    const res = await new TestClient(app).post(
      '/api/auth/register',
      registration(existing.mobile, { password: 'a-brand-new-passphrase-9' }),
    );
    expect(res.status).toBe(202);
    expect(res.body).toEqual({ status: 'ACCEPTED' });
    expect(otp.count(`+91${existing.mobile}`)).toBe(0);
    const after = await UserModel.findById(existing.id).lean();
    expect(after?.passwordHash).toBe(before?.passwordHash);
  });

  it('replaces the password of a pending sign-up and sends a fresh OTP after the cooldown', async () => {
    const { app, otp, clock } = buildApp();
    const mobile = fakeMobile();
    await new TestClient(app).post('/api/auth/register', registration(mobile));
    const first = otp.latest(`+91${mobile}`)!.code;
    clock.advance(31 * SECOND);
    await new TestClient(app).post('/api/auth/register', registration(mobile, { password: 'second-choice-passphrase' }));
    expect(otp.count(`+91${mobile}`)).toBe(2);
    expect(await UserModel.countDocuments({ mobile: `+91${mobile}` })).toBe(1);

    const c = new TestClient(app);
    expect((await c.post('/api/auth/otp/verify', { mobile, code: first })).status).toBe(400);
    expect((await c.post('/api/auth/otp/verify', { mobile, code: otp.latest(`+91${mobile}`)!.code })).status).toBe(200);
    expect((await c.post('/api/auth/login', { mobile, password: 'second-choice-passphrase' })).status).toBe(200);
  });

  it('has a TTL index that deletes unverified sign-ups', async () => {
    const indexes = await mongoose.connection.collection('users').indexes();
    expect(indexes.find((i) => i.key.pendingExpiresAt === 1)?.expireAfterSeconds).toBe(0);
  });
});

describe('OTP verification (A5, P4)', () => {
  async function registered() {
    const ctx = buildApp();
    const mobile = fakeMobile();
    await new TestClient(ctx.app).post('/api/auth/register', registration(mobile));
    return { ...ctx, mobile, code: () => ctx.otp.latest(`+91${mobile}`, 'VERIFY_MOBILE')!.code };
  }

  it('verifies the mobile, clears the pending TTL and then allows login', async () => {
    const { app, mobile, code } = await registered();
    const c = new TestClient(app);
    expect((await c.post('/api/auth/login', { mobile, password: STRONG_PASSWORD })).status).toBe(403);
    const v = await c.post('/api/auth/otp/verify', { mobile, code: code() });
    expect(v.status).toBe(200);
    const user = await UserModel.findOne({ mobile: `+91${mobile}` }).lean();
    expect(user?.mobileVerified).toBe(true);
    expect(user?.pendingExpiresAt).toBeUndefined();
    expect((await c.post('/api/auth/login', { mobile, password: STRONG_PASSWORD })).status).toBe(200);
  });

  it('burns the OTP after 3 wrong attempts', async () => {
    const { app, mobile, code } = await registered();
    const c = new TestClient(app);
    const right = code();
    const wrong = right === '000000' ? '111111' : '000000';
    for (let i = 0; i < 3; i += 1) {
      const r = await c.post('/api/auth/otp/verify', { mobile, code: wrong });
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe('OTP_INVALID');
    }
    expect((await c.post('/api/auth/otp/verify', { mobile, code: right })).status).toBe(400);
  });

  it('expires the OTP after 5 minutes', async () => {
    const { app, mobile, code, clock } = await registered();
    clock.advance(5 * MINUTE + SECOND);
    expect((await new TestClient(app).post('/api/auth/otp/verify', { mobile, code: code() })).status).toBe(400);
  });

  it('is single-use', async () => {
    const { app, mobile, code } = await registered();
    const c = new TestClient(app);
    const value = code();
    expect((await c.post('/api/auth/otp/verify', { mobile, code: value })).status).toBe(200);
    expect((await c.post('/api/auth/otp/verify', { mobile, code: value })).status).toBe(400);
  });

  it('answers an unknown mobile like a wrong code', async () => {
    const { app } = buildApp();
    const r = await new TestClient(app).post('/api/auth/otp/verify', { mobile: '6000000002', code: '123456' });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('OTP_INVALID');
  });

  it('enforces the 30 s resend cooldown and invalidates the previous code', async () => {
    const { app, mobile, otp, clock, code } = await registered();
    const c = new TestClient(app);
    const first = code();
    expect((await c.post('/api/auth/otp/resend', { mobile })).status).toBe(202);
    expect(otp.count(`+91${mobile}`)).toBe(1);
    clock.advance(31 * SECOND);
    expect((await c.post('/api/auth/otp/resend', { mobile })).status).toBe(202);
    expect(otp.count(`+91${mobile}`)).toBe(2);
    expect((await c.post('/api/auth/otp/verify', { mobile, code: first })).status).toBe(400);
  });

  it('issues at most 5 OTPs per hour per mobile and purpose', async () => {
    const { app, mobile, otp, clock } = await registered();
    const c = new TestClient(app);
    for (let i = 0; i < 6; i += 1) {
      clock.advance(31 * SECOND);
      expect((await c.post('/api/auth/otp/resend', { mobile })).status).toBe(202);
    }
    expect(otp.count(`+91${mobile}`)).toBe(5);
    clock.advance(60 * MINUTE);
    await c.post('/api/auth/otp/resend', { mobile });
    expect(otp.count(`+91${mobile}`)).toBe(6);
  });

  it('never stores the OTP in plain text', async () => {
    const { mobile, code } = await registered();
    const docs = await mongoose.connection.collection('otps').find({}).toArray();
    expect(docs).toHaveLength(1);
    expect(JSON.stringify(docs)).not.toContain(code());
    expect(JSON.stringify(docs)).not.toContain(mobile);
  });
});
