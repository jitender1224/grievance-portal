import { describe, expect, it } from 'vitest';
import { ComplaintEventModel } from '../src/modules/complaint-events/complaint-event.model.js';
import { ComplaintModel } from '../src/modules/complaints/complaint.model.js';
import { NOTE, buildApp, fileComplaint, forceState, loginAs, seedTestCatalog, useTestDb } from './helpers.js';

useTestDb();

/**
 * Object-level access control (C1, C2). Scope is applied in the DB query, so another citizen's or another
 * department's complaint is indistinguishable from a missing one: 404 NOT_FOUND (user decision, plan 02).
 */
describe('Citizen A cannot reach Citizen B complaint (C1)', () => {
  it('returns 404 on detail, history and every citizen action, and hides it from the list', async () => {
    await seedTestCatalog();
    const { app } = buildApp();
    const a = await loginAs(app, 'CITIZEN');
    const b = await loginAs(app, 'CITIZEN');
    const { referenceId } = await fileComplaint(b.client);

    for (const path of [`/api/complaints/${referenceId}`, `/api/complaints/${referenceId}/events`]) {
      const res = await a.client.get(path);
      expect({ path, status: res.status }).toEqual({ path, status: 404 });
      expect(res.body.error.code).toBe('NOT_FOUND');
    }
    expect((await a.client.post(`/api/complaints/${referenceId}/withdraw`, {})).status).toBe(404);

    await forceState(referenceId, { status: 'RESOLVED', resolvedAt: new Date('2026-12-01T09:00:00Z'), autoCloseAt: new Date('2026-12-08T09:00:00Z') });
    expect((await a.client.post(`/api/complaints/${referenceId}/confirm`, {})).status).toBe(404);
    expect((await a.client.post(`/api/complaints/${referenceId}/pushback`, { note: 'This was not fixed at all.' })).status).toBe(404);

    const list = await a.client.get('/api/complaints');
    expect(list.status).toBe(200);
    expect(list.body.items).toEqual([]);
    // Nothing changed for the real owner.
    expect((await ComplaintModel.findOne({ referenceId }).lean())?.status).toBe('RESOLVED');
    expect((await b.client.get(`/api/complaints/${referenceId}`)).status).toBe(200);
  });
});

describe('Water officer cannot act on an Electricity complaint (C2)', () => {
  it('returns 404 on detail, history, start, resolve and reject, writes no event, and hides it from the queue', async () => {
    const { water, electricity } = await seedTestCatalog();
    const { app } = buildApp();
    const citizen = await loginAs(app, 'CITIZEN');
    const waterOfficer = await loginAs(app, 'OFFICER', { departmentId: water });
    const electricityOfficer = await loginAs(app, 'OFFICER', { departmentId: electricity });
    const { referenceId } = await fileComplaint(citizen.client, 'STREETLIGHT');
    const stored = await ComplaintModel.findOne({ referenceId }).lean();
    const eventsBefore = await ComplaintEventModel.countDocuments({ complaintId: stored!._id });

    expect((await waterOfficer.client.get(`/api/complaints/${referenceId}`)).status).toBe(404);
    expect((await waterOfficer.client.get(`/api/complaints/${referenceId}/events`)).status).toBe(404);
    expect((await waterOfficer.client.post(`/api/complaints/${referenceId}/start`, { note: NOTE })).status).toBe(404);
    expect(
      (await waterOfficer.client.post(`/api/complaints/${referenceId}/reject`, { note: NOTE, reasonCode: 'DUPLICATE' })).status,
    ).toBe(404);

    await forceState(referenceId, { status: 'IN_PROGRESS', assignedOfficerId: stored!._id });
    expect((await waterOfficer.client.post(`/api/complaints/${referenceId}/resolve`, { note: NOTE })).status).toBe(404);

    const queue = await waterOfficer.client.get('/api/complaints');
    expect(queue.body.items).toEqual([]);
    expect(await ComplaintEventModel.countDocuments({ complaintId: stored!._id })).toBe(eventsBefore);

    // The right department sees it.
    expect((await electricityOfficer.client.get(`/api/complaints/${referenceId}`)).status).toBe(200);
    expect((await electricityOfficer.client.get('/api/complaints')).body.items).toHaveLength(1);
  });

  it('ignores a client-supplied department filter for officers (400, S8)', async () => {
    const { water, electricity } = await seedTestCatalog();
    const { app } = buildApp();
    const waterOfficer = await loginAs(app, 'OFFICER', { departmentId: water });
    const res = await waterOfficer.client.get(`/api/complaints?departmentId=${electricity.toString()}`);
    expect(res.status).toBe(400);
  });
});

describe('Admin scope', () => {
  it('sees complaints of every department (single jurisdiction)', async () => {
    await seedTestCatalog();
    const { app } = buildApp();
    const citizen = await loginAs(app, 'CITIZEN');
    const admin = await loginAs(app, 'ADMIN');
    await fileComplaint(citizen.client, 'STREETLIGHT');
    await fileComplaint(citizen.client, 'WATER_SUPPLY');
    await fileComplaint(citizen.client, 'OTHER');
    expect((await admin.client.get('/api/complaints')).body.items).toHaveLength(3);
  });
});
