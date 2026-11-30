import { describe, expect, it } from 'vitest';
import { ComplaintEventModel } from '../src/modules/complaint-events/complaint-event.model.js';
import { ComplaintModel } from '../src/modules/complaints/complaint.model.js';
import { COMPLAINT_INPUT, NOTE, TestClient, buildApp, fileComplaint, loginAs, seedTestCatalog, useTestDb } from './helpers.js';

useTestDb();

const HOUR = 3_600_000;

async function setup() {
  const catalog = await seedTestCatalog();
  const ctx = buildApp();
  const citizen = await loginAs(ctx.app, 'CITIZEN');
  const admin = await loginAs(ctx.app, 'ADMIN');
  const waterOfficer = await loginAs(ctx.app, 'OFFICER', { departmentId: catalog.water });
  return { ...catalog, ctx, citizen, admin, waterOfficer };
}

describe('GET /api/admin/audit (H12)', () => {
  it('returns complaint events newest first with reference ids, without note text', async () => {
    const s = await setup();
    const { referenceId } = await fileComplaint(s.citizen.client);
    await s.waterOfficer.client.post(`/api/complaints/${referenceId}/start`, { note: NOTE });
    const res = await s.admin.client.get('/api/admin/audit?source=complaint');
    expect(res.status).toBe(200);
    const items = res.body.items as Record<string, unknown>[];
    expect(items.map((i) => i.type)).toEqual(['STATUS_CHANGED', 'STATUS_CHANGED', 'CREATED']);
    expect(items[0]).toMatchObject({ source: 'complaint', referenceId, toStatus: 'IN_PROGRESS', actorRole: 'OFFICER', actorId: s.waterOfficer.user.id, hasNote: true });
    const text = JSON.stringify(res.body);
    expect(text).not.toContain(NOTE);
    expect(text).not.toContain(COMPLAINT_INPUT.title);
    expect(text).not.toContain('hash');
  });

  it('filters by referenceId, type and actor, and paginates with a cursor', async () => {
    const s = await setup();
    const a = await fileComplaint(s.citizen.client);
    await fileComplaint(s.citizen.client);
    await s.waterOfficer.client.post(`/api/complaints/${a.referenceId}/start`, { note: NOTE });

    expect((await s.admin.client.get(`/api/admin/audit?source=complaint&referenceId=${a.referenceId}`)).body.items).toHaveLength(3);
    expect((await s.admin.client.get('/api/admin/audit?source=complaint&type=CREATED')).body.items).toHaveLength(2);
    expect((await s.admin.client.get(`/api/admin/audit?source=complaint&actorId=${s.waterOfficer.user.id}`)).body.items).toHaveLength(1);

    const p1 = await s.admin.client.get('/api/admin/audit?source=complaint&limit=3');
    expect(p1.body.items).toHaveLength(3);
    const p2 = await s.admin.client.get(`/api/admin/audit?source=complaint&limit=3&cursor=${p1.body.nextCursor}`);
    expect(p2.body.items).toHaveLength(2);
    expect(p2.body.nextCursor).toBeNull();
  });

  it('returns admin events for source=admin', async () => {
    const s = await setup();
    await s.admin.client.post('/api/admin/departments', { code: 'ROADS', name: { en: 'Roads', hi: 'सड़कें' } });
    const res = await s.admin.client.get('/api/admin/audit?source=admin');
    expect(res.body.items).toEqual([
      expect.objectContaining({ source: 'admin', action: 'DEPARTMENT_CREATED', targetType: 'DEPARTMENT', actorId: s.admin.user.id }),
    ]);
  });

  it('is admin-only and validates its query (S1, S2)', async () => {
    const s = await setup();
    expect((await new TestClient(s.ctx.app).get('/api/admin/audit')).status).toBe(401);
    expect((await s.waterOfficer.client.get('/api/admin/audit')).status).toBe(403);
    for (const qs of ['source=both', 'limit=101', 'from=yesterday', 'actorId[$ne]=x', 'sort=asc']) {
      expect((await s.admin.client.get(`/api/admin/audit?${qs}`)).status).toBe(400);
    }
  });
});

describe('GET /api/admin/metrics (aggregate only, H1 / ADR-0006)', () => {
  /** Rewrites event timestamps through the raw driver (test-only) to build a known timeline. */
  async function retime(referenceId: string, hoursAfterCreate: Record<number, number>) {
    const c = await ComplaintModel.findOne({ referenceId }).lean();
    const base = c!.createdAt.getTime();
    for (const [seq, h] of Object.entries(hoursAfterCreate)) {
      await ComplaintEventModel.collection.updateOne({ complaintId: c!._id, seq: Number(seq) }, { $set: { createdAt: new Date(base + h * HOUR) } });
    }
  }

  it('computes per-department counts, reopen rate and pickup / work / end-to-end percentiles without personal data', async () => {
    const s = await setup();
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const { referenceId } = await fileComplaint(s.citizen.client);
      ids.push(referenceId);
      await s.waterOfficer.client.post(`/api/complaints/${referenceId}/start`, { note: NOTE });
      await s.waterOfficer.client.post(`/api/complaints/${referenceId}/resolve`, { note: NOTE });
      await s.citizen.client.post(`/api/complaints/${referenceId}/confirm`, {});
      // events: 1 CREATED, 2 ->ASSIGNED, 3 ->IN_PROGRESS, 4 ->RESOLVED, 5 ->CLOSED
      await retime(referenceId, { 1: 0, 2: 0, 3: 2 * (i + 1), 4: 10 * (i + 1), 5: 24 * (i + 1) });
    }
    const open = await fileComplaint(s.citizen.client, 'STREETLIGHT');
    await fileComplaint(s.citizen.client, 'OTHER');

    const res = await s.admin.client.get('/api/admin/metrics');
    expect(res.status).toBe(200);
    const water = (res.body.departments as { code: string }[]).find((d) => d.code === 'WATER') as Record<string, unknown>;
    expect(water).toMatchObject({
      counts: { total: 3, open: 0, overdue: 0, byStatus: { CLOSED: 3 } },
      reopenRate: 0,
      pickupHours: { n: 3, median: 4, p90: 6 },
      workHours: { n: 3, median: 16, p90: 24 },
      endToEndHours: { n: 3, median: 48, p90: 72 },
    });
    const electricity = (res.body.departments as { code: string }[]).find((d) => d.code === 'ELECTRICITY') as Record<string, unknown>;
    expect(electricity).toMatchObject({ counts: { total: 1, open: 1 }, pickupHours: { n: 0, median: null, p90: null } });
    expect((res.body.departments as { code: string }[]).find((d) => d.code === 'UNROUTED')).toMatchObject({ counts: { total: 1 } });

    const text = JSON.stringify(res.body);
    for (const pii of [...ids, open.referenceId, COMPLAINT_INPUT.title, s.citizen.user.id, s.waterOfficer.user.id]) expect(text).not.toContain(pii);
  });

  it('filters by department and window; admin-only; validates the query', async () => {
    const s = await setup();
    await fileComplaint(s.citizen.client);
    const scoped = await s.admin.client.get(`/api/admin/metrics?departmentId=${s.water.toString()}`);
    expect(scoped.body.departments.map((d: { code: string }) => d.code)).toEqual(['WATER']);
    const future = await s.admin.client.get('/api/admin/metrics?from=2030-01-01T00:00:00.000Z&to=2030-02-01T00:00:00.000Z');
    expect(future.body.departments.every((d: { counts: { total: number } }) => d.counts.total === 0)).toBe(true);
    expect((await s.waterOfficer.client.get('/api/admin/metrics')).status).toBe(403);
    expect((await s.admin.client.get('/api/admin/metrics?from=2026-12-01T00:00:00.000Z&to=2026-11-01T00:00:00.000Z')).status).toBe(400);
    expect((await s.admin.client.get('/api/admin/metrics?export=csv')).status).toBe(400);
  });
});
