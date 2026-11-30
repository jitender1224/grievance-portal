import { describe, expect, it } from 'vitest';
import { AdminEventModel } from '../src/modules/admin/admin-event.model.js';
import { DepartmentModel } from '../src/modules/catalog/department.model.js';
import { UserModel } from '../src/modules/users/user.model.js';
import { verifyAdminChain } from '../scripts/verify-events-core.js';
import { NOTE, TestClient, buildApp, fakeMobile, fileComplaint, loginAs, seedTestCatalog, useTestDb } from './helpers.js';

useTestDb();

async function setup() {
  const catalog = await seedTestCatalog();
  const ctx = buildApp();
  const admin = await loginAs(ctx.app, 'ADMIN');
  return { ...catalog, ctx, admin };
}

const ROADS = { code: 'ROADS', name: { en: 'Roads', hi: 'सड़कें' } };

describe('admin: departments (H8)', () => {
  it('creates a department and writes exactly one admin event', async () => {
    const s = await setup();
    const res = await s.admin.client.post('/api/admin/departments', ROADS);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: expect.any(String), ...ROADS, active: true });
    const events = await AdminEventModel.find().lean();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ seq: 1, action: 'DEPARTMENT_CREATED', targetType: 'DEPARTMENT', actorRole: 'ADMIN' });
    expect(events[0]!.actorId.toString()).toBe(s.admin.user.id);
    expect(events[0]!.targetId.toString()).toBe(res.body.id);
  });

  it('refuses a duplicate code (409) and bad input (400, S1/S2)', async () => {
    const s = await setup();
    expect((await s.admin.client.post('/api/admin/departments', { ...ROADS, code: 'WATER' })).status).toBe(409);
    for (const bad of [{ ...ROADS, code: 'bad code' }, { ...ROADS, extra: 1 }, { ...ROADS, name: { en: 'R' } }, { ...ROADS, code: { $ne: null } }]) {
      expect((await s.admin.client.post('/api/admin/departments', bad)).status).toBe(400);
    }
    expect(await AdminEventModel.countDocuments()).toBe(0);
  });

  it('lists every department including inactive ones', async () => {
    const s = await setup();
    const res = await s.admin.client.get('/api/admin/departments');
    expect(res.status).toBe(200);
    expect((res.body.items as { code: string; active: boolean }[]).map((d) => [d.code, d.active])).toEqual([
      ['ELECTRICITY', true],
      ['PARKS', false],
      ['WATER', true],
    ]);
  });

  it('renames and deactivates; new complaints in its categories then go Unrouted', async () => {
    const s = await setup();
    const res = await s.admin.client.patch(`/api/admin/departments/${s.water.toString()}`, { name: { en: 'Water Board', hi: 'जल बोर्ड' }, active: false });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ code: 'WATER', active: false, name: { en: 'Water Board' } });
    const ev = await AdminEventModel.findOne({ action: 'DEPARTMENT_UPDATED' }).lean();
    expect(ev?.changes).toMatchObject({ active: false, nameEn: 'Water Board' });

    const citizen = await loginAs(s.ctx.app, 'CITIZEN');
    expect((await fileComplaint(citizen.client, 'WATER_SUPPLY')).status).toBe('SUBMITTED');
    expect((await s.admin.client.patch(`/api/admin/departments/${s.water.toString()}`, {})).status).toBe(400);
    expect((await s.admin.client.patch('/api/admin/departments/507f1f77bcf86cd799439011', { active: true })).status).toBe(404);
  });

  it('rate-limits admin writes per user: the 61st in 15 minutes gets 429 (S7, H13)', async () => {
    const s = await setup();
    for (let i = 0; i < 60; i++) expect((await s.admin.client.post('/api/admin/departments', { ...ROADS, code: 'WATER' })).status).toBe(409);
    expect((await s.admin.client.post('/api/admin/departments', ROADS)).status).toBe(429);
  });

  it('is admin-only (401 / 403) and CSRF-protected', async () => {
    const s = await setup();
    expect((await new TestClient(s.ctx.app).get('/api/admin/departments')).status).toBe(401);
    for (const role of ['CITIZEN', 'OFFICER'] as const) {
      const { client } = await loginAs(s.ctx.app, role, role === 'OFFICER' ? { departmentId: s.water } : {});
      expect((await client.get('/api/admin/departments')).status).toBe(403);
      expect((await client.post('/api/admin/departments', ROADS)).status).toBe(403);
    }
    expect((await s.admin.client.post('/api/admin/departments', ROADS, { csrf: false })).status).toBe(403);
    expect(await DepartmentModel.countDocuments({ code: 'ROADS' })).toBe(0);
  });
});

describe('admin: officers (H9)', () => {
  async function createOfficer(s: Awaited<ReturnType<typeof setup>>, departmentId = s.water) {
    const mobile = fakeMobile();
    const res = await s.admin.client.post('/api/admin/officers', { name: 'Ravi Kumar', mobile, departmentId: departmentId.toString() });
    expect(res.status).toBe(201);
    return { mobile, id: res.body.officer.id as string, temporaryPassword: res.body.temporaryPassword as string, res };
  }

  it('creates an officer with a one-time temporary password that must be changed; never logged; admin event has no PII', async () => {
    const s = await setup();
    const { mobile, temporaryPassword, res, id } = await createOfficer(s);
    expect(temporaryPassword).toMatch(/^\S{20}$/);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.officer).toEqual({
      id,
      name: 'Ravi Kumar',
      mobileMasked: `XXXXXX${mobile.slice(-4)}`,
      departmentId: s.water.toString(),
      active: true,
      mustChangePassword: true,
    });
    const stored = await UserModel.findById(id).lean();
    expect(stored?.passwordHash).not.toContain(temporaryPassword);

    const login = await new TestClient(s.ctx.app).post('/api/auth/login', { mobile, password: temporaryPassword });
    expect(login.status).toBe(200);
    expect(login.body.user).toMatchObject({ role: 'OFFICER', mustChangePassword: true });

    expect(s.ctx.logs.text).not.toContain(temporaryPassword);
    expect(s.ctx.logs.text).not.toContain(mobile);
    const ev = await AdminEventModel.findOne({ action: 'OFFICER_CREATED' }).lean();
    expect(JSON.stringify(ev)).not.toContain('Ravi');
    expect(JSON.stringify(ev)).not.toContain(mobile.slice(-6));
    expect(ev?.changes).toMatchObject({ departmentId: s.water, active: true });
  });

  it('refuses a mobile already registered (409) and an inactive department (400)', async () => {
    const s = await setup();
    const { mobile } = await createOfficer(s);
    expect((await s.admin.client.post('/api/admin/officers', { name: 'Other', mobile, departmentId: s.water.toString() })).status).toBe(409);
    expect((await s.admin.client.post('/api/admin/officers', { name: 'Other', mobile: fakeMobile(), departmentId: s.parks.toString() })).status).toBe(400);
    expect((await s.admin.client.post('/api/admin/officers', { name: 'Other', mobile: fakeMobile(), departmentId: s.water.toString(), role: 'ADMIN' })).status).toBe(400);
  });

  it('lists officers with masked mobiles and no secrets', async () => {
    const s = await setup();
    await createOfficer(s);
    await createOfficer(s, s.electricity);
    const res = await s.admin.client.get(`/api/admin/officers?departmentId=${s.water.toString()}`);
    expect(res.body.items).toHaveLength(1);
    const text = JSON.stringify(res.body);
    for (const secret of ['passwordHash', 'failedLoginCount', '+91']) expect(text).not.toContain(secret);
  });

  it('moving an officer revokes their session; the next login carries the new department', async () => {
    const s = await setup();
    const officer = await loginAs(s.ctx.app, 'OFFICER', { departmentId: s.water });
    expect((await officer.client.get('/api/complaints')).status).toBe(200);
    const res = await s.admin.client.patch(`/api/admin/officers/${officer.user.id}`, { departmentId: s.electricity.toString() });
    expect(res.status).toBe(200);
    expect((await officer.client.get('/api/complaints')).status).toBe(401);

    const again = new TestClient(s.ctx.app);
    const login = await again.post('/api/auth/login', { mobile: officer.user.mobile, password: officer.user.password });
    expect(login.body.user.departmentId).toBe(s.electricity.toString());
    expect(await AdminEventModel.countDocuments({ action: 'OFFICER_UPDATED' })).toBe(1);
  });

  it('a deactivated officer is logged out at once and cannot log in (generic 401); reactivation restores access', async () => {
    const s = await setup();
    const officer = await loginAs(s.ctx.app, 'OFFICER', { departmentId: s.water });
    expect((await s.admin.client.patch(`/api/admin/officers/${officer.user.id}`, { active: false })).status).toBe(200);
    expect((await officer.client.get('/api/complaints')).status).toBe(401);
    expect((await officer.client.post('/api/auth/refresh')).status).toBe(401);
    const login = await new TestClient(s.ctx.app).post('/api/auth/login', { mobile: officer.user.mobile, password: officer.user.password });
    expect(login.status).toBe(401);
    expect(login.body.error.code).toBe('INVALID_CREDENTIALS');

    expect((await s.admin.client.patch(`/api/admin/officers/${officer.user.id}`, { active: true })).status).toBe(200);
    expect((await new TestClient(s.ctx.app).post('/api/auth/login', { mobile: officer.user.mobile, password: officer.user.password })).status).toBe(200);
  });

  it('refuses to move or deactivate an officer holding IN_PROGRESS work until it is released by reassign (H9, H10)', async () => {
    const s = await setup();
    const citizen = await loginAs(s.ctx.app, 'CITIZEN');
    const officer = await loginAs(s.ctx.app, 'OFFICER', { departmentId: s.water });
    const { referenceId } = await fileComplaint(citizen.client);
    await officer.client.post(`/api/complaints/${referenceId}/start`, { note: NOTE });

    for (const body of [{ active: false }, { departmentId: s.electricity.toString() }]) {
      const res = await s.admin.client.patch(`/api/admin/officers/${officer.user.id}`, body);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('OFFICER_HAS_OPEN_WORK');
    }
    const release = await s.admin.client.post(`/api/complaints/${referenceId}/reassign`, {
      toDepartmentId: s.water.toString(),
      reasonCode: 'RELEASE_OFFICER',
      note: 'Officer is moving to another department.',
    });
    expect(release.status).toBe(200);
    expect(release.body).toMatchObject({ status: 'ASSIGNED', assignedOfficerId: null });
    expect((await s.admin.client.patch(`/api/admin/officers/${officer.user.id}`, { active: false })).status).toBe(200);
  });

  it('only manages officers: an admin or citizen id is 404; admin-only routes', async () => {
    const s = await setup();
    const citizen = await loginAs(s.ctx.app, 'CITIZEN');
    expect((await s.admin.client.patch(`/api/admin/officers/${citizen.user.id}`, { active: false })).status).toBe(404);
    expect((await s.admin.client.patch(`/api/admin/officers/${s.admin.user.id}`, { active: false })).status).toBe(404);
    expect((await citizen.client.get('/api/admin/officers')).status).toBe(403);
    expect((await citizen.client.post('/api/admin/officers', { name: 'X Y', mobile: fakeMobile(), departmentId: s.water.toString() })).status).toBe(403);
  });

  it('admin events form one verifiable chain; a direct DB edit is detected', async () => {
    const s = await setup();
    await s.admin.client.post('/api/admin/departments', ROADS);
    await createOfficer(s);
    await Promise.all([1, 2, 3].map((i) => s.admin.client.post('/api/admin/departments', { code: `D${i}X`, name: { en: `Dept ${i}`, hi: `विभाग ${i}` } })));
    const events = await AdminEventModel.find().sort({ seq: 1 }).lean();
    expect(events.map((e) => e.seq)).toEqual([1, 2, 3, 4, 5]);
    expect(await verifyAdminChain()).toEqual({ checked: 5, broken: null });
    await AdminEventModel.collection.updateOne({ seq: 2 }, { $set: { action: 'DEPARTMENT_UPDATED' } });
    expect(await verifyAdminChain()).toEqual({ checked: 5, broken: { seq: 2, problem: 'HASH_MISMATCH' } });
    await expect(AdminEventModel.deleteMany({})).rejects.toThrow(/append-only/);
  });
});
