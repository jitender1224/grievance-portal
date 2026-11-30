import type { Express } from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createComplaintSchema, registerSchema } from '@grievance/shared';
import { z } from 'zod';
import { buildOpenApi } from '../src/docs/openapi.js';
import { ENDPOINTS, type Endpoint } from '../src/docs/registry.js';
import { PDF } from './fixtures.js';
import { COMPLAINT_INPUT, NOTE, STRONG_PASSWORD, TestClient, buildApp, fakeMobile, loginAs, seedTestCatalog, useTestDb } from './helpers.js';

useTestDb();

const devApp = () => buildApp({ nodeEnv: 'development', devOtpEndpoint: true });

/** Every "METHOD /path" the Express app really serves (Express 5 router internals: rawPath on mounted routers). */
function mountedRoutes(app: Express): Set<string> {
  const out = new Set<string>();
  type Layer = { route?: { path: string; methods: Record<string, boolean> }; handle: { stack?: Layer[] }; rawPath?: unknown };
  const walk = (stack: Layer[], prefix: string) => {
    for (const l of stack) {
      if (l.route) {
        for (const m of Object.keys(l.route.methods).filter((k) => k !== '_all')) {
          const p = `${prefix}${l.route.path}`.replace(/\/$/, '') || '/';
          out.add(`${m.toUpperCase()} ${p}`);
        }
      } else if (l.handle.stack) {
        walk(l.handle.stack, prefix + (typeof l.rawPath === 'string' ? l.rawPath : ''));
      }
    }
  };
  walk((app as unknown as { router: { stack: Layer[] } }).router.stack, '');
  return out;
}

const toExpress = (openapiPath: string) => openapiPath.replace(/\{(\w+)\}/g, ':$1');

describe('API docs availability (plan 05 K1)', () => {
  it.each([
    ['test', {}],
    ['production', { nodeEnv: 'production' as const }],
  ])('is not mounted in %s (plain 404)', async (_env, cfg) => {
    const { app } = buildApp(cfg);
    for (const path of ['/api/docs', '/api/docs/', '/api/docs/openapi.json', '/api/docs/init.js', '/api/docs/swagger-ui-bundle.js']) {
      expect((await request(app).get(path)).status).toBe(404);
    }
  });

  it('serves Swagger UI and the spec in development', async () => {
    const { app } = devApp();
    const page = await request(app).get('/api/docs/');
    expect(page.status).toBe(200);
    expect(page.headers['content-type']).toMatch(/text\/html/);
    expect(page.text).toContain('swagger-ui-bundle.js');
    const spec = await request(app).get('/api/docs/openapi.json');
    expect(spec.status).toBe(200);
    expect(spec.body.openapi).toBe('3.1.0');
    expect((await request(app).get('/api/docs')).status).toBe(301);
  });
});

describe('API docs page security (plan 05 K4, K5)', () => {
  it('uses its own strict CSP with no inline scripts; other routes keep the API CSP', async () => {
    const { app } = devApp();
    const page = await request(app).get('/api/docs/');
    const csp = page.headers['content-security-policy'] as string;
    expect(csp).toBe(
      "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    expect(page.text).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/); // every script is an external file
    expect(page.headers['x-content-type-options']).toBe('nosniff');
    const health = await request(app).get('/api/health');
    expect(health.headers['content-security-policy']).toContain("default-src 'none'");
    expect(health.headers['content-security-policy']).not.toContain('unsafe-inline');
  });

  it('serves only the known Swagger assets; no traversal into node_modules', async () => {
    const { app } = devApp();
    for (const f of ['swagger-ui-bundle.js', 'swagger-ui-standalone-preset.js', 'swagger-ui.css', 'init.js']) {
      expect((await request(app).get(`/api/docs/${f}`)).status).toBe(200);
    }
    for (const bad of ['/api/docs/package.json', '/api/docs/../../package.json', '/api/docs/%2e%2e/%2e%2e/package.json', '/api/docs/index.js']) {
      expect((await request(app).get(bad)).status).toBe(404);
    }
  });

  it('the init script adds the CSRF header for unsafe methods and stores nothing', async () => {
    const { app } = devApp();
    const js = (await request(app).get('/api/docs/init.js')).text;
    expect(js).toContain('/api/auth/csrf');
    expect(js).toContain('X-CSRF-Token');
    expect(js).not.toMatch(/localStorage|sessionStorage|document\.cookie/);
  });
});

describe('OpenAPI document (plan 05 K2, K3)', () => {
  const spec = buildOpenApi() as {
    openapi: string;
    paths: Record<string, Record<string, { summary?: string; tags?: string[]; responses: Record<string, unknown>; requestBody?: { content: Record<string, { schema: unknown }> }; security?: unknown[] }>>;
    components: { securitySchemes: Record<string, unknown> };
  };

  it('documents exactly the routes the app serves (no missing, no stale)', () => {
    const { app } = devApp();
    const served = [...mountedRoutes(app)].filter((r) => !r.includes('/api/docs')).sort();
    const documented = ENDPOINTS.map((e) => `${e.method.toUpperCase()} ${toExpress(e.path)}`).sort();
    expect(documented).toEqual(served);
    const inSpec = Object.entries(spec.paths).flatMap(([p, ops]) => Object.keys(ops).map((m) => `${m.toUpperCase()} ${toExpress(p)}`)).sort();
    expect(inSpec).toEqual(served);
  });

  it('every operation has a summary, a tag, a success response and the standard errors', () => {
    for (const [path, ops] of Object.entries(spec.paths)) {
      for (const [method, op] of Object.entries(ops)) {
        const where = `${method.toUpperCase()} ${path}`;
        expect(op.summary, where).toBeTruthy();
        expect(op.tags?.length, where).toBe(1);
        expect(Object.keys(op.responses).some((s) => /^2\d\d$/.test(s)), where).toBe(true);
        expect(op.responses['429'], where).toBeDefined();
      }
    }
    expect(Object.keys(spec.components.securitySchemes).sort()).toEqual(['csrfToken', 'sessionCookie']);
  });

  it('request bodies are generated from the same shared Zod schemas the routes validate with', () => {
    const register = spec.paths['/api/auth/register']!.post!.requestBody!.content['application/json']!.schema;
    expect(register).toEqual(z.toJSONSchema(registerSchema, { io: 'input', unrepresentable: 'any' }));
    const create = spec.paths['/api/complaints']!.post!.requestBody!.content;
    expect(create['application/json']!.schema).toEqual(z.toJSONSchema(createComplaintSchema, { io: 'input', unrepresentable: 'any' }));
    expect(Object.keys(create)).toContain('multipart/form-data');
  });

  it('marks protected operations with the session cookie, and unsafe ones with the CSRF header', () => {
    const me = spec.paths['/api/auth/me']!.get!;
    expect(me.security).toEqual([{ sessionCookie: [] }]);
    const start = spec.paths['/api/complaints/{referenceId}/start']!.post!;
    expect(start.security).toEqual([{ sessionCookie: [], csrfToken: [] }]);
    expect(spec.paths['/api/health']!.get!.security).toEqual([]);
  });
});

describe('documented responses match real responses (contract, strict - extra fields fail)', () => {
  it('every documented endpoint is exercised and its success response matches the documented schema', async () => {
    const covered = new Set<string>();
    const ep = (method: Endpoint['method'], path: string) => {
      const e = ENDPOINTS.find((x) => x.method === method && x.path === path);
      if (!e) throw new Error(`not documented: ${method} ${path}`);
      return e;
    };
    const check = (res: request.Response, method: Endpoint['method'], path: string) => {
      const e = ep(method, path);
      expect({ op: `${method} ${path}`, status: res.status }).toEqual({ op: `${method} ${path}`, status: e.success.status });
      if (e.success.schema) {
        const parsed = e.success.schema.safeParse(res.body);
        expect(parsed.success ? null : { op: `${method} ${path}`, issues: parsed.error.issues.slice(0, 3) }).toBeNull();
      }
      covered.add(`${method} ${path}`);
      return res;
    };

    const catalog = await seedTestCatalog();
    const ctx = devApp();
    const { app } = ctx;
    const anon = new TestClient(app);
    check(await anon.get('/api/health'), 'get', '/api/health');
    check(await anon.get('/api/auth/csrf'), 'get', '/api/auth/csrf');

    // Registration, OTP (through the documented dev route), login, session.
    const mobile = fakeMobile();
    check(await anon.post('/api/auth/register', { name: 'Docs Citizen', mobile, password: STRONG_PASSWORD, preferredLanguage: 'en', consent: { accepted: true, version: 'v0-draft' } }), 'post', '/api/auth/register');
    await new Promise((r) => setTimeout(r, 0));
    ctx.clock.advance(31_000);
    check(await anon.post('/api/auth/otp/resend', { mobile }), 'post', '/api/auth/otp/resend');
    const otp = check(await anon.get(`/api/dev/otp?mobile=${mobile}`), 'get', '/api/dev/otp');
    check(await anon.post('/api/auth/otp/verify', { mobile, code: otp.body.code }), 'post', '/api/auth/otp/verify');
    const citizen = new TestClient(app);
    check(await citizen.post('/api/auth/login', { mobile, password: STRONG_PASSWORD }), 'post', '/api/auth/login');
    await citizen.fetchCsrf();
    check(await citizen.get('/api/auth/me'), 'get', '/api/auth/me');
    check(await citizen.post('/api/auth/refresh'), 'post', '/api/auth/refresh');
    await citizen.fetchCsrf();
    check(await citizen.get('/api/categories'), 'get', '/api/categories');

    // Complaints as the citizen.
    const created = check(await citizen.upload('/api/complaints', { categoryCode: 'WATER_SUPPLY', ...COMPLAINT_INPUT }, [{ content: PDF, filename: 'bill.pdf', contentType: 'application/pdf' }]), 'post', '/api/complaints');
    const ref = created.body.referenceId as string;
    check(await citizen.get('/api/complaints'), 'get', '/api/complaints');
    const detail = check(await citizen.get(`/api/complaints/${ref}`), 'get', '/api/complaints/{referenceId}');
    check(await citizen.get(`/api/complaints/${ref}/events`), 'get', '/api/complaints/{referenceId}/events');
    check(await citizen.get(`/api/complaints/${ref}/attachments/${detail.body.attachments[0].id}`), 'get', '/api/complaints/{referenceId}/attachments/{attachmentId}');

    // Officer actions.
    const officer = await loginAs(app, 'OFFICER', { departmentId: catalog.water });
    check(await officer.client.post(`/api/complaints/${ref}/start`, { note: NOTE }), 'post', '/api/complaints/{referenceId}/start');
    check(await officer.client.post(`/api/complaints/${ref}/resolve`, { note: NOTE }), 'post', '/api/complaints/{referenceId}/resolve');
    check(await citizen.post(`/api/complaints/${ref}/pushback`, { note: 'The supply is still off in the evening.' }), 'post', '/api/complaints/{referenceId}/pushback');
    await officer.client.post(`/api/complaints/${ref}/start`, { note: NOTE });
    await officer.client.post(`/api/complaints/${ref}/resolve`, { note: NOTE });
    check(await citizen.post(`/api/complaints/${ref}/confirm`, {}), 'post', '/api/complaints/{referenceId}/confirm');
    const second = (await citizen.post('/api/complaints', { categoryCode: 'WATER_SUPPLY', ...COMPLAINT_INPUT })).body.referenceId as string;
    check(await officer.client.post(`/api/complaints/${second}/reject`, { note: NOTE, reasonCode: 'DUPLICATE' }), 'post', '/api/complaints/{referenceId}/reject');
    const third = (await citizen.post('/api/complaints', { categoryCode: 'WATER_SUPPLY', ...COMPLAINT_INPUT })).body.referenceId as string;
    check(await citizen.post(`/api/complaints/${third}/withdraw`, {}), 'post', '/api/complaints/{referenceId}/withdraw');

    // Admin.
    const admin = await loginAs(app, 'ADMIN');
    const unrouted = (await citizen.post('/api/complaints', { categoryCode: 'OTHER', ...COMPLAINT_INPUT })).body.referenceId as string;
    check(await admin.client.post(`/api/complaints/${unrouted}/assign`, { departmentId: catalog.water.toString() }), 'post', '/api/complaints/{referenceId}/assign');
    check(await admin.client.post(`/api/complaints/${unrouted}/reassign`, { toDepartmentId: catalog.electricity.toString(), reasonCode: 'WRONG_DEPARTMENT', note: NOTE }), 'post', '/api/complaints/{referenceId}/reassign');
    check(await admin.client.get('/api/admin/departments'), 'get', '/api/admin/departments');
    const dept = check(await admin.client.post('/api/admin/departments', { code: 'ROADS', name: { en: 'Roads', hi: 'सड़कें' } }), 'post', '/api/admin/departments');
    check(await admin.client.patch(`/api/admin/departments/${dept.body.id}`, { active: false }), 'patch', '/api/admin/departments/{departmentId}');
    check(await admin.client.get('/api/admin/officers'), 'get', '/api/admin/officers');
    const off = check(await admin.client.post('/api/admin/officers', { name: 'Docs Officer', mobile: fakeMobile(), departmentId: catalog.water.toString() }), 'post', '/api/admin/officers');
    check(await admin.client.patch(`/api/admin/officers/${off.body.officer.id}`, { active: false }), 'patch', '/api/admin/officers/{userId}');
    check(await admin.client.get('/api/admin/audit?source=complaint'), 'get', '/api/admin/audit');
    check(await admin.client.get('/api/admin/audit?source=admin'), 'get', '/api/admin/audit');
    check(await admin.client.get('/api/admin/metrics'), 'get', '/api/admin/metrics');

    // Password flows.
    check(await citizen.post('/api/auth/password/change', { currentPassword: STRONG_PASSWORD, newPassword: 'harbour-violet-lantern-93' }), 'post', '/api/auth/password/change');
    await citizen.fetchCsrf();
    check(await citizen.post('/api/auth/logout'), 'post', '/api/auth/logout');
    const reset = new TestClient(app);
    check(await reset.post('/api/auth/password/forgot', { mobile }), 'post', '/api/auth/password/forgot');
    const code = (await reset.get(`/api/dev/otp?mobile=${mobile}`)).body.code as string;
    check(await reset.post('/api/auth/password/reset', { mobile, code, newPassword: 'meadow-copper-signal-58' }), 'post', '/api/auth/password/reset');

    // Every documented endpoint was exercised, and every documented response schema matched a real response.
    expect([...covered].sort()).toEqual(ENDPOINTS.map((e) => `${e.method} ${e.path}`).sort());
    expect(mongoose.connection.readyState).toBe(1);
  });
});
