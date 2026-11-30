import { describe, expect, it } from 'vitest';
import { ComplaintEventModel } from '../src/modules/complaint-events/complaint-event.model.js';
import { ComplaintNoteModel } from '../src/modules/complaint-events/complaint-note.model.js';
import { ComplaintModel } from '../src/modules/complaints/complaint.model.js';
import { DAY, NOTE, buildApp, fileComplaint, forceState, loginAs, seedTestCatalog, useTestDb } from './helpers.js';

useTestDb();

const REASON = { reasonCode: 'WRONG_DEPARTMENT', note: 'This is a streetlight issue, not water supply.' };

async function setup() {
  const catalog = await seedTestCatalog();
  const ctx = buildApp();
  const citizen = await loginAs(ctx.app, 'CITIZEN');
  const admin = await loginAs(ctx.app, 'ADMIN');
  const waterOfficer = await loginAs(ctx.app, 'OFFICER', { departmentId: catalog.water });
  const electricityOfficer = await loginAs(ctx.app, 'OFFICER', { departmentId: catalog.electricity });
  const { referenceId } = await fileComplaint(citizen.client);
  const reassign = (body: Record<string, unknown>) => admin.client.post(`/api/complaints/${referenceId}/reassign`, body);
  return { ...catalog, ctx, citizen, admin, waterOfficer, electricityOfficer, referenceId, reassign };
}

describe('admin reassign (DESIGN.md section 6, plan 03 H10)', () => {
  it('moves the complaint, logs REASSIGNED with from/to department, and access follows at once', async () => {
    const s = await setup();
    const res = await s.reassign({ toDepartmentId: s.electricity.toString(), ...REASON });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ASSIGNED', departmentId: s.electricity.toString() });

    const doc = await ComplaintModel.findOne({ referenceId: s.referenceId }).lean();
    expect(doc).toMatchObject({ reassignmentCount: 1, assignedOfficerId: null });
    expect(doc?.overdueClockAt?.toISOString()).toBe(s.ctx.clock.now().toISOString());
    const ev = await ComplaintEventModel.findOne({ complaintId: doc!._id, type: 'REASSIGNED' }).lean();
    expect(ev).toMatchObject({ fromStatus: 'ASSIGNED', toStatus: 'ASSIGNED', actorRole: 'ADMIN', reasonCode: 'WRONG_DEPARTMENT' });
    expect(ev?.metadata?.fromDepartmentId?.toString()).toBe(s.water.toString());
    expect(ev?.metadata?.departmentId?.toString()).toBe(s.electricity.toString());
    expect((await ComplaintNoteModel.findById(ev?.noteId).lean())?.text).toBe(REASON.note);

    expect((await s.waterOfficer.client.get(`/api/complaints/${s.referenceId}`)).status).toBe(404);
    const history = await s.electricityOfficer.client.get(`/api/complaints/${s.referenceId}/events`);
    expect(history.status).toBe(200);
    expect((history.body.items as { type: string }[]).map((e) => e.type)).toEqual(['CREATED', 'STATUS_CHANGED', 'REASSIGNED']);
  });

  it('from RESOLVED: clears the auto-close deadline, keeps the pushback count', async () => {
    const s = await setup();
    const now = s.ctx.clock.now();
    await forceState(s.referenceId, { status: 'RESOLVED', resolvedAt: now, autoCloseAt: new Date(now.getTime() + 7 * DAY), pushbackCount: 1 });
    expect((await s.reassign({ toDepartmentId: s.electricity.toString(), ...REASON })).status).toBe(200);
    expect(await ComplaintModel.findOne({ referenceId: s.referenceId }).lean()).toMatchObject({
      status: 'ASSIGNED',
      autoCloseAt: null,
      resolvedAt: null,
      pushbackCount: 1,
    });
  });

  it.each(['CLOSED', 'REJECTED', 'WITHDRAWN'])('is refused from terminal %s (409)', async (status) => {
    const s = await setup();
    await forceState(s.referenceId, { status });
    const res = await s.reassign({ toDepartmentId: s.electricity.toString(), ...REASON });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_TRANSITION');
  });

  it('needs a reason code and note, an active department, and the same department only to release an officer', async () => {
    const s = await setup();
    const to = s.electricity.toString();
    for (const body of [
      { toDepartmentId: to, reasonCode: 'WRONG_DEPARTMENT' },
      { toDepartmentId: to, note: NOTE },
      { toDepartmentId: to, reasonCode: 'BECAUSE', note: NOTE },
      { toDepartmentId: s.parks.toString(), ...REASON },
      { toDepartmentId: s.water.toString(), ...REASON },
    ]) {
      expect((await s.reassign(body)).status).toBe(400);
    }
    expect((await s.reassign({ toDepartmentId: s.water.toString(), reasonCode: 'RELEASE_OFFICER', note: NOTE })).status).toBe(200);
  });

  it('is admin-only (officers and citizens get 403)', async () => {
    const s = await setup();
    for (const client of [s.waterOfficer.client, s.citizen.client]) {
      expect((await client.post(`/api/complaints/${s.referenceId}/reassign`, { toDepartmentId: s.electricity.toString(), ...REASON })).status).toBe(403);
    }
  });
});
