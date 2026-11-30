import { describe, expect, it } from 'vitest';
import { isValidReferenceId } from '@grievance/shared';
import { ComplaintEventModel } from '../src/modules/complaint-events/complaint-event.model.js';
import { ComplaintModel } from '../src/modules/complaints/complaint.model.js';
import { COMPLAINT_INPUT, TestClient, buildApp, fileComplaint, loginAs, seedTestCatalog, useTestDb } from './helpers.js';

useTestDb();

const body = (overrides: Record<string, unknown> = {}) => ({ categoryCode: 'WATER_SUPPLY', ...COMPLAINT_INPUT, ...overrides });

describe('POST /api/complaints - creation and routing', () => {
  it('routes a mapped category to its department: 201, ASSIGNED, CREATED + system STATUS_CHANGED events', async () => {
    const { water } = await seedTestCatalog();
    const ctx = buildApp();
    const { client, user } = await loginAs(ctx.app, 'CITIZEN');
    const res = await client.post('/api/complaints', body());
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ referenceId: expect.any(String), status: 'ASSIGNED', createdAt: expect.any(String) });
    expect(isValidReferenceId(res.body.referenceId)).toBe(true);

    const stored = await ComplaintModel.findOne({ referenceId: res.body.referenceId }).lean();
    expect(stored).toMatchObject({ status: 'ASSIGNED', pushbackCount: 0, reassignmentCount: 0, version: 0 });
    expect(stored?.citizenId.toString()).toBe(user.id);
    expect(stored?.departmentId?.toString()).toBe(water.toString());
    expect(stored?.overdueClockAt?.toISOString()).toBe(ctx.clock.now().toISOString());

    const events = await ComplaintEventModel.find({ complaintId: stored!._id }).sort({ seq: 1 }).lean();
    expect(events.map((e) => [e.seq, e.type, e.fromStatus ?? null, e.toStatus, e.actorRole])).toEqual([
      [1, 'CREATED', null, 'SUBMITTED', 'CITIZEN'],
      [2, 'STATUS_CHANGED', 'SUBMITTED', 'ASSIGNED', 'SYSTEM'],
    ]);
    // Events carry IDs only - never the complaint text (ADR-0002 decision 5).
    expect(JSON.stringify(events)).not.toContain(COMPLAINT_INPUT.title);
  });

  it.each(['OTHER', 'PARK_MAINTENANCE'])('keeps %s (no / inactive department) SUBMITTED in the Unrouted queue', async (code) => {
    await seedTestCatalog();
    const { client } = await loginAs(buildApp().app, 'CITIZEN');
    const res = await client.post('/api/complaints', body({ categoryCode: code }));
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('SUBMITTED');
    const stored = await ComplaintModel.findOne({ referenceId: res.body.referenceId }).lean();
    expect(stored?.departmentId).toBeNull();
    expect(await ComplaintEventModel.countDocuments({ complaintId: stored!._id })).toBe(1);
  });

  it('gives every complaint its own reference ID', async () => {
    await seedTestCatalog();
    const { client } = await loginAs(buildApp().app, 'CITIZEN');
    const ids = await Promise.all(Array.from({ length: 5 }, () => fileComplaint(client)));
    expect(new Set(ids.map((i) => i.referenceId)).size).toBe(5);
  });

  it.each([
    ['unknown category', { categoryCode: 'NOPE' }],
    ['inactive category', { categoryCode: 'RETIRED' }],
    ['title too short', { title: 'abc' }],
    ['description too short', { description: 'too short' }],
    ['blank location', { location: '   ' }],
    ['unknown field (mass assignment)', { status: 'RESOLVED' }],
    ['client-supplied owner', { citizenId: '507f1f77bcf86cd799439011' }],
    ['client-supplied department', { departmentId: '507f1f77bcf86cd799439011' }],
  ])('rejects %s with 400 (S1, S8)', async (_label, overrides) => {
    await seedTestCatalog();
    const { client } = await loginAs(buildApp().app, 'CITIZEN');
    const res = await client.post('/api/complaints', body(overrides));
    expect(res.status).toBe(400);
    expect(await ComplaintModel.countDocuments()).toBe(0);
  });

  it('rejects operator injection (S2)', async () => {
    await seedTestCatalog();
    const { client } = await loginAs(buildApp().app, 'CITIZEN');
    for (const evil of [{ categoryCode: { $ne: null } }, { 'title.x': 'a' }, { title: { $gt: '' } }]) {
      const res = await client.post('/api/complaints', body(evil));
      expect(res.status).toBe(400);
    }
    expect(await ComplaintModel.countDocuments()).toBe(0);
  });

  it('needs a session (401) and the CITIZEN role (403)', async () => {
    await seedTestCatalog();
    const { app } = buildApp();
    expect((await new TestClient(app).post('/api/complaints', body())).status).toBe(401);
    for (const role of ['OFFICER', 'ADMIN'] as const) {
      const { client } = await loginAs(app, role);
      const res = await client.post('/api/complaints', body());
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
  });

  it('needs a CSRF token (S6)', async () => {
    await seedTestCatalog();
    const { client } = await loginAs(buildApp().app, 'CITIZEN');
    const res = await client.post('/api/complaints', body(), { csrf: false });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_INVALID');
  });

  it('rate-limits creation per citizen: the 11th complaint in an hour gets 429 (S7, G15)', async () => {
    await seedTestCatalog();
    const { client } = await loginAs(buildApp().app, 'CITIZEN');
    for (let i = 0; i < 10; i++) expect((await client.post('/api/complaints', body())).status).toBe(201);
    const res = await client.post('/api/complaints', body());
    expect(res.status).toBe(429);
    expect(res.headers['retry-after']).toBeDefined();
  });

  it('never logs complaint text (P4, G16)', async () => {
    await seedTestCatalog();
    const ctx = buildApp();
    const { client } = await loginAs(ctx.app, 'CITIZEN');
    await fileComplaint(client);
    expect(ctx.logs.text).not.toContain(COMPLAINT_INPUT.title);
    expect(ctx.logs.text).not.toContain(COMPLAINT_INPUT.description);
    expect(ctx.logs.text).not.toContain(COMPLAINT_INPUT.location);
  });
});

describe('GET /api/complaints/:referenceId - detail', () => {
  it('returns the owner a DTO with the overdue flag and no internal fields', async () => {
    await seedTestCatalog();
    const { client } = await loginAs(buildApp().app, 'CITIZEN');
    const { referenceId } = await fileComplaint(client);
    const res = await client.get(`/api/complaints/${referenceId}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      referenceId,
      status: 'ASSIGNED',
      categoryCode: 'WATER_SUPPLY',
      ...COMPLAINT_INPUT,
      pushbackCount: 0,
      isOverdue: false,
      autoCloseAt: null,
    });
    // Citizens never see officer ids (G17).
    for (const internal of ['_id', '__v', 'version', 'citizenId', 'attachmentIds', 'assignedOfficerId']) expect(res.body).not.toHaveProperty(internal);
  });

  it('answers 400 for a malformed reference and 404 for a wrong check digit', async () => {
    await seedTestCatalog();
    const { client } = await loginAs(buildApp().app, 'CITIZEN');
    const { referenceId } = await fileComplaint(client);
    expect((await client.get('/api/complaints/not-a-reference')).status).toBe(400);
    const wrongDigit = referenceId.slice(0, -1) + String((Number(referenceId.at(-1)) + 1) % 10);
    expect((await client.get(`/api/complaints/${wrongDigit}`)).status).toBe(404);
  });
});
