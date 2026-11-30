import cookieParser from 'cookie-parser';
import express, { type Express } from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { errorHandler } from '../src/middleware/error-handler.js';
import { requireAuth, requireRole, scopeFilter } from '../src/middleware/auth.js';
import { buildApp, loginAs, useTestDb, type TestContext } from './helpers.js';

useTestDb();

/** A probe app using the real RBAC middleware, the way later slices will mount it. */
function probe(ctx: TestContext): Express {
  const app = express();
  app.use(cookieParser());
  const auth = requireAuth(ctx.deps);
  app.get('/any', auth, (req, res) => res.json({ auth: req.auth }));
  app.get('/citizen', auth, requireRole('CITIZEN'), (req, res) => res.json({ scope: scopeFilter(req.auth!) }));
  app.get('/officer', auth, requireRole('OFFICER'), (req, res) => res.json({ scope: scopeFilter(req.auth!) }));
  app.get('/admin', auth, requireRole('ADMIN'), (req, res) => res.json({ scope: scopeFilter(req.auth!) }));
  app.get('/staff', auth, requireRole('OFFICER', 'ADMIN'), (_req, res) => res.json({ ok: true }));
  app.use(errorHandler(ctx.deps));
  return app;
}

function as(app: Express, path: string, access: string | undefined) {
  const r = request(app).get(path);
  return access ? r.set('Cookie', `__Host-access=${access}`) : r;
}

describe('RBAC (C1-C3, S8)', () => {
  it('requires a session (401) before any role check', async () => {
    const ctx = buildApp();
    const res = await as(probe(ctx), '/admin', undefined);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it.each([
    ['CITIZEN', { '/citizen': 200, '/officer': 403, '/admin': 403, '/staff': 403 }],
    ['OFFICER', { '/citizen': 403, '/officer': 200, '/admin': 403, '/staff': 200 }],
    ['ADMIN', { '/citizen': 403, '/officer': 403, '/admin': 200, '/staff': 200 }],
  ] as const)('%s gets exactly its routes', async (role, matrix) => {
    const ctx = buildApp();
    const app = probe(ctx);
    const { client } = await loginAs(ctx.app, role);
    for (const [path, status] of Object.entries(matrix)) {
      const res = await as(app, path, client.cookie('__Host-access'));
      expect({ path, status: res.status }).toEqual({ path, status });
      if (status === 403) expect(res.body.error.code).toBe('FORBIDDEN');
    }
  });

  it('derives scope only from the verified session: citizen by owner, officer by department, admin global', async () => {
    const ctx = buildApp();
    const app = probe(ctx);
    const departmentId = new mongoose.Types.ObjectId();
    const citizen = await loginAs(ctx.app, 'CITIZEN');
    const officer = await loginAs(ctx.app, 'OFFICER', { departmentId });
    const admin = await loginAs(ctx.app, 'ADMIN');

    expect((await as(app, '/citizen', citizen.client.cookie('__Host-access'))).body.scope).toEqual({ citizenId: citizen.user.id });
    expect((await as(app, '/officer', officer.client.cookie('__Host-access'))).body.scope).toEqual({
      departmentId: departmentId.toString(),
    });
    expect((await as(app, '/admin', admin.client.cookie('__Host-access'))).body.scope).toEqual({});

    // Client-supplied identity is ignored.
    const spoof = await as(app, '/any?role=ADMIN&userId=x', citizen.client.cookie('__Host-access')).set('X-Role', 'ADMIN');
    expect(spoof.body.auth.role).toBe('CITIZEN');
  });

  it('denies an officer with no department (deny by default, C3)', async () => {
    const ctx = buildApp();
    const { client } = await loginAs(ctx.app, 'OFFICER', { departmentId: null });
    const res = await as(probe(ctx), '/officer', client.cookie('__Host-access'));
    expect(res.status).toBe(403);
  });

  it('blocks every other route while a password change is required', async () => {
    const ctx = buildApp();
    const { client } = await loginAs(ctx.app, 'ADMIN', { mustChangePassword: true });
    const res = await as(probe(ctx), '/admin', client.cookie('__Host-access'));
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
  });
});
