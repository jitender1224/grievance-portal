import { describe, expect, it } from 'vitest';
import { AUTO_CLOSE_DAYS, MAX_PUSHBACKS } from '@grievance/shared';
import { ComplaintEventModel } from '../src/modules/complaint-events/complaint-event.model.js';
import { ComplaintModel } from '../src/modules/complaints/complaint.model.js';
import { DAY, NOTE, buildApp, fileComplaint, forceState, loginAs, seedTestCatalog, useTestDb } from './helpers.js';

useTestDb();

const REASON = 'The leak is still there, water is wasting on the road.';

async function resolvedComplaint() {
  const { water } = await seedTestCatalog();
  const ctx = buildApp();
  const citizen = await loginAs(ctx.app, 'CITIZEN');
  const officer = await loginAs(ctx.app, 'OFFICER', { departmentId: water });
  const { referenceId } = await fileComplaint(citizen.client);
  const base = `/api/complaints/${referenceId}`;
  expect((await officer.client.post(`${base}/start`, { note: NOTE })).status).toBe(200);
  expect((await officer.client.post(`${base}/resolve`, { note: NOTE })).status).toBe(200);
  return { ctx, citizen, officer, referenceId, base };
}

describe('single pushback flow (DESIGN.md sections 1-2, MAX_PUSHBACKS)', () => {
  it('policy allows exactly one pushback', () => {
    expect(MAX_PUSHBACKS).toBe(1);
  });

  it('pushback reopens, counts, clears the auto-close deadline and restarts the overdue clock', async () => {
    const { ctx, citizen, base, referenceId } = await resolvedComplaint();
    const res = await citizen.client.post(`${base}/pushback`, { note: REASON });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'REOPENED', pushbackCount: 1, autoCloseAt: null });
    const doc = await ComplaintModel.findOne({ referenceId }).lean();
    expect(doc?.overdueClockAt?.toISOString()).toBe(ctx.clock.now().toISOString());
    const last = await ComplaintEventModel.findOne({ complaintId: doc!._id }).sort({ seq: -1 }).lean();
    expect(last).toMatchObject({ type: 'PUSHBACK', fromStatus: 'RESOLVED', toStatus: 'REOPENED', actorRole: 'CITIZEN' });
  });

  it('after the limit, a second pushback is refused with PUSHBACK_LIMIT_REACHED; confirm still works', async () => {
    const { ctx, citizen, officer, base, referenceId } = await resolvedComplaint();
    expect((await citizen.client.post(`${base}/pushback`, { note: REASON })).status).toBe(200);
    expect((await officer.client.post(`${base}/start`, { note: NOTE })).status).toBe(200);
    ctx.clock.advance(60_000);
    const resolved = await officer.client.post(`${base}/resolve`, { note: NOTE });
    expect(resolved.status).toBe(200);
    // Each new RESOLVED gets a fresh deadline.
    expect(resolved.body.autoCloseAt).toBe(new Date(ctx.clock.now().getTime() + AUTO_CLOSE_DAYS * DAY).toISOString());

    const second = await citizen.client.post(`${base}/pushback`, { note: REASON });
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('PUSHBACK_LIMIT_REACHED');
    expect((await ComplaintModel.findOne({ referenceId }).lean())?.status).toBe('RESOLVED');

    const confirm = await citizen.client.post(`${base}/confirm`, {});
    expect(confirm.status).toBe(200);
    expect(confirm.body.status).toBe('CLOSED');
  });

  it('pushback at or after autoCloseAt is refused with PUSHBACK_WINDOW_CLOSED', async () => {
    const { ctx, citizen, base, referenceId } = await resolvedComplaint();
    await forceState(referenceId, { autoCloseAt: ctx.clock.now() });
    const res = await citizen.client.post(`${base}/pushback`, { note: REASON });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PUSHBACK_WINDOW_CLOSED');
  });

  it('a closed complaint can never be reopened', async () => {
    const { citizen, base } = await resolvedComplaint();
    expect((await citizen.client.post(`${base}/confirm`, {})).status).toBe(200);
    const res = await citizen.client.post(`${base}/pushback`, { note: REASON });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_TRANSITION');
  });

  it('confirm takes no body fields (no rating, G1)', async () => {
    const { citizen, base } = await resolvedComplaint();
    expect((await citizen.client.post(`${base}/confirm`, { rating: 5 })).status).toBe(400);
  });
});
