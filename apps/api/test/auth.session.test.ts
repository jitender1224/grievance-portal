import jwt from 'jsonwebtoken';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { ALLOWED_ORIGIN, MINUTE, TestClient, buildApp, createUser, loginAs, setCookies, useTestDb } from './helpers.js';

useTestDb();

const SECOND = 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function meWith(app: Parameters<typeof request>[0], access: string | undefined) {
  const req = request(app).get('/api/auth/me').set('Origin', ALLOWED_ORIGIN);
  return access ? req.set('Cookie', `__Host-access=${access}`) : req;
}

describe('session: access JWT in httpOnly cookie (A2)', () => {
  it('authenticates /me from the cookie only', async () => {
    const { app } = buildApp();
    const { client, user } = await loginAs(app, 'CITIZEN');
    const me = await client.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.id).toBe(user.id);

    const anon = await meWith(app, undefined);
    expect(anon.status).toBe(401);
    expect(anon.body.error.code).toBe('UNAUTHENTICATED');

    // A bearer header is not an accepted transport.
    const bearer = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${client.cookie('__Host-access')}`);
    expect(bearer.status).toBe(401);
  });

  it('rejects a forged or tampered JWT', async () => {
    const { app } = buildApp();
    const { client } = await loginAs(app, 'CITIZEN');
    const real = client.cookie('__Host-access')!;
    const claims = jwt.decode(real) as Record<string, unknown>;

    const wrongKey = jwt.sign({ ...claims, role: 'ADMIN' }, 'attacker-secret-attacker-secret-0000', { algorithm: 'HS256' });
    expect((await meWith(app, wrongKey)).status).toBe(401);

    const [h, , s] = real.split('.');
    const escalated = Buffer.from(JSON.stringify({ ...claims, role: 'ADMIN' })).toString('base64url');
    expect((await meWith(app, `${h}.${escalated}.${s}`)).status).toBe(401);

    const none = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.`;
    expect((await meWith(app, none)).status).toBe(401);
  });

  it('expires the access JWT after 15 minutes; refresh issues a new one', async () => {
    const { app, clock } = buildApp();
    const { client } = await loginAs(app, 'CITIZEN');
    clock.advance(15 * MINUTE + SECOND);
    expect((await client.get('/api/auth/me')).status).toBe(401);
    expect((await client.post('/api/auth/refresh')).status).toBe(200);
    expect((await client.get('/api/auth/me')).status).toBe(200);
  });
});

describe('session: logout invalidates tokens immediately (P2 amended)', () => {
  it('clears both cookies and makes a copied access JWT and refresh token useless', async () => {
    const { app } = buildApp();
    const { client } = await loginAs(app, 'CITIZEN');
    const oldAccess = client.cookie('__Host-access')!;
    const oldRefresh = client.cookie('__Secure-refresh')!;

    const out = await client.post('/api/auth/logout');
    expect(out.status).toBe(204);
    const cleared = Object.fromEntries(setCookies(out).map((c) => [c.name, c]));
    for (const name of ['__Host-access', '__Secure-refresh']) {
      expect(cleared[name]?.value).toBe('');
      expect(new Date(String(cleared[name]?.attributes.expires)).getTime()).toBeLessThan(Date.now());
    }

    // Replaying copies of the old tokens fails at once - no 15-minute window.
    expect((await meWith(app, oldAccess)).status).toBe(401);
    const replay = await request(app)
      .post('/api/auth/refresh')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Cookie', `__Secure-refresh=${oldRefresh}; __Host-access=${oldAccess}`)
      .set('X-CSRF-Token', client.csrfToken ?? '');
    expect(replay.status).not.toBe(200);
    expect(setCookies(replay).map((c) => c.name)).not.toContain('__Host-access');
  });

  it('requires a CSRF token bound to the logged-in session (pre-login token is rejected)', async () => {
    const { app } = buildApp();
    const user = await createUser('CITIZEN');
    const client = new TestClient(app);
    const preLoginToken = await client.fetchCsrf();
    expect((await client.post('/api/auth/login', { mobile: user.mobile, password: user.password })).status).toBe(200);

    client.csrfToken = preLoginToken; // stale: bound to the pre-session, not the new session family
    const out = await client.post('/api/auth/logout');
    expect(out.status).toBe(403);
    expect(out.body.error.code).toBe('CSRF_INVALID');
    expect((await client.get('/api/auth/me')).status).toBe(200);
  });
});

describe('session: refresh rotation (A3)', () => {
  it('rotates both tokens and invalidates the previous access JWT once the 10 s grace ends', async () => {
    const { app, clock } = buildApp();
    const { client } = await loginAs(app, 'CITIZEN');
    const oldAccess = client.cookie('__Host-access')!;
    const oldRefresh = client.cookie('__Secure-refresh')!;

    const r = await client.post('/api/auth/refresh');
    expect(r.status).toBe(200);
    expect(client.cookie('__Host-access')).not.toBe(oldAccess);
    expect(client.cookie('__Secure-refresh')).not.toBe(oldRefresh);
    expect(JSON.stringify(r.body)).not.toContain(client.cookie('__Secure-refresh')!);

    clock.advance(11 * SECOND);
    expect((await meWith(app, oldAccess)).status).toBe(401);
    expect((await client.get('/api/auth/me')).status).toBe(200);
  });

  it('detects reuse of a rotated refresh token and revokes the whole family', async () => {
    const { app, clock } = buildApp();
    const { client } = await loginAs(app, 'CITIZEN');
    const stolenRefresh = client.cookie('__Secure-refresh')!;
    expect((await client.post('/api/auth/refresh')).status).toBe(200);
    clock.advance(11 * SECOND);

    const attacker = new TestClient(app);
    attacker.jar.set('__Secure-refresh', { value: stolenRefresh, path: '/api/auth' });
    attacker.jar.set('__Host-access', { value: client.cookie('__Host-access')!, path: '/' });
    for (const [name, c] of client.jar) if (!attacker.jar.has(name)) attacker.jar.set(name, c);
    attacker.csrfToken = client.csrfToken;
    const reuse = await attacker.post('/api/auth/refresh');
    expect(reuse.status).toBe(401);

    // The legitimate user's current tokens are now dead too.
    expect((await client.get('/api/auth/me')).status).toBe(401);
    expect((await client.post('/api/auth/refresh')).status).toBe(401);
  });

  it('allows the previous refresh token once within the 10 s grace (parallel tabs)', async () => {
    const { app } = buildApp();
    const { client } = await loginAs(app, 'CITIZEN');
    const previous = client.cookie('__Secure-refresh')!;
    expect((await client.post('/api/auth/refresh')).status).toBe(200);

    const tab = new TestClient(app);
    for (const [name, c] of client.jar) tab.jar.set(name, { ...c });
    tab.jar.set('__Secure-refresh', { value: previous, path: '/api/auth' });
    tab.csrfToken = client.csrfToken;
    expect((await tab.post('/api/auth/refresh')).status).toBe(200);

    // A second use of the same previous token is reuse.
    const again = new TestClient(app);
    for (const [name, c] of client.jar) again.jar.set(name, { ...c });
    again.jar.set('__Secure-refresh', { value: previous, path: '/api/auth' });
    again.csrfToken = client.csrfToken;
    expect((await again.post('/api/auth/refresh')).status).toBe(401);
  });
});

describe('session: lifetimes per role (P2)', () => {
  it('citizen refresh slides for 7 days', async () => {
    const { app, clock } = buildApp();
    const { client } = await loginAs(app, 'CITIZEN');
    clock.advance(6 * DAY);
    expect((await client.post('/api/auth/refresh')).status).toBe(200);
    clock.advance(7 * DAY + MINUTE);
    expect((await client.post('/api/auth/refresh')).status).toBe(401);
  });

  it('citizen session has a 30-day absolute cap even with regular refreshes', async () => {
    const { app, clock } = buildApp();
    const { client } = await loginAs(app, 'CITIZEN');
    for (let d = 0; d < 4; d += 1) {
      clock.advance(6 * DAY);
      expect((await client.post('/api/auth/refresh')).status).toBe(200);
    }
    clock.advance(6 * DAY + MINUTE); // 30 days + 1 minute
    expect((await client.post('/api/auth/refresh')).status).toBe(401);
  });

  it('officer session has an 8-hour absolute cap', async () => {
    const { app, clock } = buildApp();
    const { client } = await loginAs(app, 'OFFICER');
    for (let h = 0; h < 7; h += 1) {
      clock.advance(HOUR);
      expect((await client.post('/api/auth/refresh')).status).toBe(200);
    }
    clock.advance(HOUR + MINUTE);
    expect((await client.post('/api/auth/refresh')).status).toBe(401);
  });
});
