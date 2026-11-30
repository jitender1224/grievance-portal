import { describe, expect, it } from 'vitest';
import { STRONG_PASSWORD, TestClient, buildApp, createUser, setCookies, useTestDb } from './helpers.js';

useTestDb();

describe('login: NoSQL injection (S2)', () => {
  it('rejects {"mobile": {"$ne": null}} with 400 and issues no session', async () => {
    const { app } = buildApp();
    await createUser('CITIZEN'); // a real account the injection would match
    const client = new TestClient(app);
    const res = await client.post('/api/auth/login', { mobile: { $ne: null }, password: STRONG_PASSWORD });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_INPUT');
    expect(res.body.user).toBeUndefined();
    expect(setCookies(res).map((c) => c.name)).not.toContain('__Host-access');
    expect(client.cookie('__Host-access')).toBeUndefined();
  });

  it.each([
    ['password operator', (m: string) => ({ mobile: m, password: { $ne: null } })],
    ['$gt on mobile', () => ({ mobile: { $gt: '' }, password: 'x' })],
    ['$regex on mobile', () => ({ mobile: { $regex: '.*' }, password: 'x' })],
    ['nested operator in array', () => ({ mobile: [{ $ne: null }], password: 'x' })],
  ])('rejects %s', async (_label, build) => {
    const { app } = buildApp();
    const user = await createUser('CITIZEN');
    const client = new TestClient(app);
    const res = await client.post('/api/auth/login', build(user.mobile));
    expect(res.status).toBe(400);
    expect(client.cookie('__Host-access')).toBeUndefined();
  });

  it('rejects a non-string mobile even without operators (strict Zod, S1)', async () => {
    const { app } = buildApp();
    const client = new TestClient(app);
    const res = await client.post('/api/auth/login', { mobile: 9876543210, password: 'x' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('rejects unknown fields such as role', async () => {
    const { app } = buildApp();
    const user = await createUser('CITIZEN');
    const client = new TestClient(app);
    const res = await client.post('/api/auth/login', { mobile: user.mobile, password: user.password, role: 'ADMIN' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
  });
});

describe('login: session cookies (A2)', () => {
  it('sets the access JWT and refresh token only as httpOnly, Secure, SameSite=Strict cookies', async () => {
    const { app } = buildApp();
    const user = await createUser('CITIZEN');
    const client = new TestClient(app);
    const res = await client.post('/api/auth/login', { mobile: user.mobile, password: user.password });
    expect(res.status).toBe(200);

    const cookies = Object.fromEntries(setCookies(res).map((c) => [c.name, c]));
    const access = cookies['__Host-access'];
    const refresh = cookies['__Secure-refresh'];
    expect(access).toBeDefined();
    expect(refresh).toBeDefined();
    for (const c of [access!, refresh!]) {
      expect(c.attributes.httponly).toBe(true);
      expect(c.attributes.secure).toBe(true);
      expect(c.attributes.samesite).toBe('Strict');
      expect(c.attributes.domain).toBeUndefined();
    }
    expect(access!.attributes.path).toBe('/');
    expect(refresh!.attributes.path).toBe('/api/auth');
    expect(access!.value.split('.')).toHaveLength(3); // a JWT

    // Tokens never appear in the body; the body never leaks internals.
    const body = JSON.stringify(res.body);
    expect(body).not.toContain(access!.value);
    expect(body).not.toContain(refresh!.value);
    expect(body).not.toMatch(/passwordHash|failedLoginCount|argon2/);
    expect(res.body.user).toMatchObject({ role: 'CITIZEN', mobileMasked: `XXXXXX${user.mobile.slice(-4)}` });
    expect(body).not.toContain(user.mobile);
  });

  it('accepts the mobile with +91 or 0 prefix', async () => {
    const { app } = buildApp();
    const user = await createUser('CITIZEN');
    for (const mobile of [`+91${user.mobile}`, `0${user.mobile}`]) {
      const res = await new TestClient(app).post('/api/auth/login', { mobile, password: user.password });
      expect(res.status).toBe(200);
    }
  });
});

describe('login: no account enumeration (A4)', () => {
  it('answers an unknown mobile exactly like a wrong password', async () => {
    const { app } = buildApp();
    const user = await createUser('CITIZEN');
    const wrong = await new TestClient(app).post('/api/auth/login', { mobile: user.mobile, password: 'not-the-password-123' });
    const unknown = await new TestClient(app).post('/api/auth/login', { mobile: '6000000001', password: 'not-the-password-123' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    const strip = (b: { error: Record<string, unknown> }) => ({ ...b.error, requestId: undefined });
    expect(strip(unknown.body)).toEqual(strip(wrong.body));
    expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('refuses an unverified account only after a correct password', async () => {
    const { app } = buildApp();
    const user = await createUser('CITIZEN', { mobileVerified: false });
    const wrong = await new TestClient(app).post('/api/auth/login', { mobile: user.mobile, password: 'not-the-password-123' });
    expect(wrong.status).toBe(401);
    const right = await new TestClient(app).post('/api/auth/login', { mobile: user.mobile, password: user.password });
    expect(right.status).toBe(403);
    expect(right.body.error.code).toBe('MOBILE_NOT_VERIFIED');
    expect(setCookies(right).map((c) => c.name)).not.toContain('__Host-access');
  });
});

describe('login: rate limit (S7, P8)', () => {
  it('limits login attempts per mobile across number formats and returns Retry-After', async () => {
    const { app } = buildApp();
    const user = await createUser('CITIZEN');
    const formats = [user.mobile, `+91${user.mobile}`, `0${user.mobile}`];
    const statuses: number[] = [];
    let last;
    for (let i = 0; i < 11; i += 1) {
      last = await new TestClient(app).post('/api/auth/login', { mobile: formats[i % 3], password: 'wrong-password-xyz' });
      statuses.push(last.status);
    }
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(last!.status).toBe(429);
    expect(last!.body.error.code).toBe('RATE_LIMITED');
    expect(Number(last!.headers['retry-after'])).toBeGreaterThan(0);
  });
});
