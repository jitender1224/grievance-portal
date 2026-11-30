import { describe, expect, it } from 'vitest';
import { OVERDUE_DAYS } from '@grievance/shared';
import { DAY, NOTE, buildApp, fileComplaint, forceState, loginAs, seedTestCatalog, useTestDb } from './helpers.js';

useTestDb();

type Item = { referenceId: string; status: string; isOverdue: boolean };
const refs = (body: { items: Item[] }) => body.items.map((i) => i.referenceId);

describe('GET /api/complaints - department-scoped listing', () => {
  it('needs a session (401)', async () => {
    const { app } = buildApp();
    const { TestClient } = await import('./helpers.js');
    expect((await new TestClient(app).get('/api/complaints')).status).toBe(401);
  });

  it('citizen sees own, officer sees own department, newest first, list DTO has no description', async () => {
    const { water } = await seedTestCatalog();
    const ctx = buildApp();
    const a = await loginAs(ctx.app, 'CITIZEN');
    const b = await loginAs(ctx.app, 'CITIZEN');
    const officer = await loginAs(ctx.app, 'OFFICER', { departmentId: water });
    const first = await fileComplaint(a.client, 'WATER_SUPPLY');
    ctx.clock.advance(1000);
    const second = await fileComplaint(b.client, 'WATER_SUPPLY');
    ctx.clock.advance(1000);
    await fileComplaint(a.client, 'STREETLIGHT');

    expect(refs((await a.client.get('/api/complaints')).body)).toHaveLength(2);
    const queue = await officer.client.get('/api/complaints');
    expect(refs(queue.body)).toEqual([second.referenceId, first.referenceId]);
    expect(queue.body.items[0]).not.toHaveProperty('description');
    expect(queue.body.items[0]).toMatchObject({ categoryCode: 'WATER_SUPPLY', title: expect.any(String), isOverdue: false });
  });

  it('paginates with a stable cursor and filters by status', async () => {
    const { water } = await seedTestCatalog();
    const ctx = buildApp();
    const citizen = await loginAs(ctx.app, 'CITIZEN');
    const officer = await loginAs(ctx.app, 'OFFICER', { departmentId: water });
    const created: string[] = [];
    for (let i = 0; i < 5; i++) created.push((await fileComplaint(citizen.client)).referenceId);
    await officer.client.post(`/api/complaints/${created[0]}/start`, { note: NOTE });

    const page1 = await officer.client.get('/api/complaints?limit=2');
    expect(page1.body.items).toHaveLength(2);
    expect(page1.body.nextCursor).toEqual(expect.any(String));
    const page2 = await officer.client.get(`/api/complaints?limit=2&cursor=${page1.body.nextCursor}`);
    const page3 = await officer.client.get(`/api/complaints?limit=2&cursor=${page2.body.nextCursor}`);
    expect(page3.body.nextCursor).toBeNull();
    expect([...refs(page1.body), ...refs(page2.body), ...refs(page3.body)].sort()).toEqual([...created].sort());

    expect(refs((await officer.client.get('/api/complaints?status=IN_PROGRESS')).body)).toEqual([created[0]]);
    expect(refs((await officer.client.get('/api/complaints?status=IN_PROGRESS&status=ASSIGNED')).body)).toHaveLength(5);
  });

  it.each([
    ['limit over 50', 'limit=51'],
    ['unknown status', 'status=DONE'],
    ['unknown parameter', 'sort=title'],
    ['garbage cursor', 'cursor=%7B%22x%22%3A1%7D'],
    ['officer unrouted filter', 'unrouted=true'],
    ['operator injection', 'status[$ne]=CLOSED'],
  ])('rejects %s with 400', async (_label, qs) => {
    const { water } = await seedTestCatalog();
    const officer = await loginAs(buildApp().app, 'OFFICER', { departmentId: water });
    expect((await officer.client.get(`/api/complaints?${qs}`)).status).toBe(400);
  });
});

describe('overdue flag (> OVERDUE_DAYS since entering ASSIGNED, display only - ADR-0003, ADR-0005)', () => {
  it('uses the 7-day policy constant', () => {
    expect(OVERDUE_DAYS).toBe(7);
  });

  it('is false at exactly 7 days and true 1 ms later; the filter agrees; resolved complaints are never overdue', async () => {
    const { water } = await seedTestCatalog();
    const ctx = buildApp();
    const citizen = await loginAs(ctx.app, 'CITIZEN');
    const officer = await loginAs(ctx.app, 'OFFICER', { departmentId: water });
    const now = ctx.clock.now().getTime();
    const edge = await fileComplaint(citizen.client);
    const late = await fileComplaint(citizen.client);
    const resolved = await fileComplaint(citizen.client);
    const fresh = await fileComplaint(citizen.client);
    await forceState(edge.referenceId, { overdueClockAt: new Date(now - OVERDUE_DAYS * DAY) });
    await forceState(late.referenceId, { overdueClockAt: new Date(now - OVERDUE_DAYS * DAY - 1) });
    await forceState(resolved.referenceId, { overdueClockAt: new Date(now - 30 * DAY), status: 'RESOLVED' });

    const all = (await officer.client.get('/api/complaints')).body.items as Item[];
    const flag = Object.fromEntries(all.map((i) => [i.referenceId, i.isOverdue]));
    expect(flag).toEqual({
      [edge.referenceId]: false,
      [late.referenceId]: true,
      [resolved.referenceId]: false,
      [fresh.referenceId]: false,
    });
    expect(refs((await officer.client.get('/api/complaints?overdue=true')).body)).toEqual([late.referenceId]);
    expect(refs((await officer.client.get('/api/complaints?overdue=false')).body).sort()).toEqual(
      [edge.referenceId, resolved.referenceId, fresh.referenceId].sort(),
    );
    expect((await officer.client.get(`/api/complaints/${late.referenceId}`)).body.isOverdue).toBe(true);
    // Display only: no status change happened.
    expect((await officer.client.get(`/api/complaints/${late.referenceId}`)).body.status).toBe('ASSIGNED');
  });
});

describe('admin-only filters', () => {
  it('admin can filter by department and see the Unrouted queue', async () => {
    const { electricity } = await seedTestCatalog();
    const ctx = buildApp();
    const citizen = await loginAs(ctx.app, 'CITIZEN');
    const admin = await loginAs(ctx.app, 'ADMIN');
    const street = await fileComplaint(citizen.client, 'STREETLIGHT');
    const other = await fileComplaint(citizen.client, 'OTHER');
    await fileComplaint(citizen.client, 'WATER_SUPPLY');
    expect(refs((await admin.client.get(`/api/complaints?departmentId=${electricity.toString()}`)).body)).toEqual([street.referenceId]);
    expect(refs((await admin.client.get('/api/complaints?unrouted=true')).body)).toEqual([other.referenceId]);
  });
});
