import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config/env.js';
import { createLogger } from '../src/lib/logger.js';
import { errorHandler } from '../src/middleware/error-handler.js';
import { ALLOWED_ORIGIN, LogCapture, TestClient, buildApp, testConfig, useTestDb } from './helpers.js';

useTestDb();

describe('platform: security headers (S4)', () => {
  it('sets helmet headers and a restrictive CSP, hides x-powered-by', async () => {
    const { app } = buildApp();
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
    const csp = res.headers['content-security-policy'] as string;
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain('unsafe-inline');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['strict-transport-security']).toBeDefined();
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('platform: CORS allow-list (S5)', () => {
  it('allows a configured origin with credentials', async () => {
    const { app } = buildApp();
    const res = await request(app).get('/api/health').set('Origin', ALLOWED_ORIGIN);
    expect(res.headers['access-control-allow-origin']).toBe(ALLOWED_ORIGIN);
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });

  it('does not grant CORS to an unknown origin (never *)', async () => {
    const { app } = buildApp();
    const res = await request(app).get('/api/health').set('Origin', 'https://evil.example');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    const preflight = await request(app)
      .options('/api/auth/login')
      .set('Origin', 'https://evil.example')
      .set('Access-Control-Request-Method', 'POST');
    expect(preflight.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('platform: origin check + CSRF (S6, P7)', () => {
  it('rejects a state-changing request with no Origin or Referer', async () => {
    const { app } = buildApp();
    const res = await request(app).post('/api/auth/login').send({ mobile: '9876543210', password: 'x' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('ORIGIN_REJECTED');
  });

  it('rejects a state-changing request from an unknown origin', async () => {
    const { app } = buildApp();
    const res = await request(app)
      .post('/api/auth/login')
      .set('Origin', 'https://evil.example')
      .send({ mobile: '9876543210', password: 'x' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('ORIGIN_REJECTED');
  });

  it('rejects a state-changing request without a CSRF token', async () => {
    const { app } = buildApp();
    const client = new TestClient(app);
    const res = await client.post('/api/auth/login', { mobile: '9876543210', password: 'x' }, { csrf: false });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_INVALID');
  });

  it('rejects a CSRF token that was issued to another browser', async () => {
    const { app } = buildApp();
    const a = new TestClient(app);
    const b = new TestClient(app);
    await a.fetchCsrf();
    await b.fetchCsrf();
    b.csrfToken = a.csrfToken;
    const res = await b.post('/api/auth/login', { mobile: '9876543210', password: 'x' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_INVALID');
  });

  it('issues the CSRF cookie with __Host- prefix rules', async () => {
    const { app } = buildApp();
    const client = new TestClient(app);
    const res = await client.get('/api/auth/csrf');
    expect(res.status).toBe(200);
    expect(typeof res.body.csrfToken).toBe('string');
    const header = ([] as string[]).concat(res.headers['set-cookie'] ?? []).join('\n');
    expect(header).toMatch(/__Host-csrf=[^;]+;.*Path=\/;.*HttpOnly;.*Secure;.*SameSite=Strict/);
  });
});

describe('platform: input hardening (S1, S2)', () => {
  it.each([
    ['dotted key', { 'mobile.x': '1', password: 'x' }],
    ['operator key at top level', { $where: 'sleep(1000)', mobile: '9876543210', password: 'x' }],
    ['prototype pollution key', JSON.parse('{"__proto__": {"admin": true}, "mobile": "9876543210", "password": "x"}')],
  ])('rejects %s with 400 INVALID_INPUT', async (_label, body) => {
    const { app } = buildApp();
    const client = new TestClient(app);
    const res = await client.post('/api/auth/login', body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_INPUT');
  });

  it('rejects operator keys in the query string', async () => {
    const { app } = buildApp();
    const res = await request(app).get('/api/health?mobile[$ne]=1');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_INPUT');
  });

  it('returns 400 for malformed JSON and 413 for an oversized body', async () => {
    const { app } = buildApp();
    const client = new TestClient(app);
    await client.fetchCsrf();
    const bad = await client.post('/api/auth/login', '{"mobile":', { headers: { 'Content-Type': 'application/json' } });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('INVALID_INPUT');
    const big = await client.post('/api/auth/login', { mobile: '9876543210', password: 'x'.repeat(200_000) });
    expect(big.status).toBe(413);
    expect(big.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });
});

describe('platform: errors (S9)', () => {
  it('returns a generic 404 with a request id', async () => {
    const { app } = buildApp();
    const res = await request(app).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: { code: 'NOT_FOUND', message: 'The requested resource was not found.', requestId: expect.any(String) },
    });
  });

  it('localises messages to Hindi from Accept-Language', async () => {
    const { app } = buildApp();
    const res = await request(app).get('/api/nope').set('Accept-Language', 'hi-IN,hi;q=0.9');
    expect(res.body.error.message).toBe('अनुरोधित संसाधन नहीं मिला।');
  });

  it('hides internal error details in production and logs them server-side', async () => {
    const logs = new LogCapture();
    const deps = {
      config: testConfig({ nodeEnv: 'production' }),
      logger: createLogger({ level: 'info', destination: logs }),
    };
    const mini = express();
    mini.get('/boom', () => {
      throw new Error('E11000 duplicate key secret-internal-detail');
    });
    mini.use(errorHandler(deps));
    const res = await request(mini).get('/boom');
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe('INTERNAL_ERROR');
    expect(res.body.error.message).toBe('Something went wrong. Please try again later.');
    expect(JSON.stringify(res.body)).not.toContain('secret-internal-detail');
    expect(res.body.error.stack).toBeUndefined();
    expect(logs.text).toContain('secret-internal-detail');
  });
});

describe('platform: config (fail fast)', () => {
  const base = {
    NODE_ENV: 'production',
    PORT: '8443',
    MONGODB_URI: 'mongodb://localhost:27017/grievance?replicaSet=rs0',
    JWT_ACCESS_SECRET: 'a'.repeat(32),
    CSRF_SECRET: 'b'.repeat(32),
    OTP_SECRET: 'c'.repeat(32),
    HASH_KEY_SECRET: 'd'.repeat(32),
    CORS_ORIGINS: 'https://portal.example.gov.in',
    UPLOAD_DIR: '/var/lib/grievance/uploads',
  };

  it('loads a valid environment', () => {
    const cfg = loadConfig(base);
    expect(cfg.corsOrigins).toEqual(['https://portal.example.gov.in']);
    expect(cfg.devOtpEndpoint).toBe(false);
  });

  it('refuses DEV_OTP_ENDPOINT in production', () => {
    expect(() => loadConfig({ ...base, DEV_OTP_ENDPOINT: 'true' })).toThrow(/DEV_OTP_ENDPOINT/);
  });

  it('requires an absolute UPLOAD_DIR outside the repo and any public/static folder (F3, plan 03 H5)', () => {
    expect(loadConfig(base).uploadDir).toBe('/var/lib/grievance/uploads');
    const missing: Record<string, string> = { ...base };
    delete missing.UPLOAD_DIR;
    expect(() => loadConfig(missing)).toThrow(/UPLOAD_DIR/);
    expect(() => loadConfig({ ...base, UPLOAD_DIR: 'uploads' })).toThrow(/UPLOAD_DIR/);
    expect(() => loadConfig({ ...base, UPLOAD_DIR: '/srv/www/public/uploads' })).toThrow(/UPLOAD_DIR/);
    expect(() => loadConfig({ ...base, UPLOAD_DIR: '/srv/app/static' })).toThrow(/UPLOAD_DIR/);
    const repoUploads = new URL('../uploads', import.meta.url).pathname;
    expect(() => loadConfig({ ...base, UPLOAD_DIR: repoUploads })).toThrow(/UPLOAD_DIR/);
    // The repository root is above app/ (ADR-0007): a folder next to app/ is still inside the repo.
    const besideApp = new URL('../../../uploads', import.meta.url).pathname;
    expect(() => loadConfig({ ...base, UPLOAD_DIR: besideApp })).toThrow(/UPLOAD_DIR/);
  });

  it('refuses short secrets and a wildcard CORS origin', () => {
    expect(() => loadConfig({ ...base, JWT_ACCESS_SECRET: 'short' })).toThrow(/JWT_ACCESS_SECRET/);
    expect(() => loadConfig({ ...base, CORS_ORIGINS: '*' })).toThrow(/CORS_ORIGINS/);
  });
});

describe('platform: dev OTP route', () => {
  it('is not registered outside development', async () => {
    const { app } = buildApp({ devOtpEndpoint: true });
    const res = await request(app).get('/api/dev/otp?mobile=9876543210');
    expect(res.status).toBe(404);
  });
});
