import { describe, expect, it } from 'vitest';
import { acquireLease } from '../src/lib/job-lock.js';
import { ComplaintEventModel } from '../src/modules/complaint-events/complaint-event.model.js';
import { ComplaintModel } from '../src/modules/complaints/complaint.model.js';
import { createComplaintService } from '../src/modules/complaints/complaint.service.js';
import { DAY, MINUTE, NOTE, buildApp, fileComplaint, loginAs, seedTestCatalog, useTestDb } from './helpers.js';

useTestDb();

async function resolved() {
  const { water } = await seedTestCatalog();
  const ctx = buildApp();
  const citizen = await loginAs(ctx.app, 'CITIZEN');
  const officer = await loginAs(ctx.app, 'OFFICER', { departmentId: water });
  const { referenceId } = await fileComplaint(citizen.client);
  await officer.client.post(`/api/complaints/${referenceId}/start`, { note: NOTE });
  await officer.client.post(`/api/complaints/${referenceId}/resolve`, { note: NOTE });
  const doc = await ComplaintModel.findOne({ referenceId }).lean();
  return { ctx, citizen, referenceId, doc: doc!, service: createComplaintService(ctx.deps) };
}

describe('auto-close (DESIGN.md section 2, G7)', () => {
  it('closes only RESOLVED complaints whose autoCloseAt has passed, with a SYSTEM event', async () => {
    const { referenceId, doc, service } = await resolved();
    const deadline = doc.autoCloseAt!.getTime();

    expect(await service.closeDue(new Date(deadline - 1))).toBe(0);
    expect((await ComplaintModel.findById(doc._id).lean())?.status).toBe('RESOLVED');

    expect(await service.closeDue(new Date(deadline))).toBe(1);
    const closed = await ComplaintModel.findOne({ referenceId }).lean();
    expect(closed?.status).toBe('CLOSED');
    expect(closed?.version).toBe(doc.version + 1);
    const last = await ComplaintEventModel.findOne({ complaintId: doc._id }).sort({ seq: -1 }).lean();
    expect(last).toMatchObject({ type: 'STATUS_CHANGED', fromStatus: 'RESOLVED', toStatus: 'CLOSED', actorRole: 'SYSTEM', reasonCode: 'AUTO_CLOSED' });
    expect(last?.actorId ?? null).toBeNull();

    expect(await service.closeDue(new Date(deadline + DAY))).toBe(0); // idempotent
  });

  it('a citizen confirm racing the job: exactly one wins, exactly one CLOSED event', async () => {
    const { citizen, referenceId, doc, service } = await resolved();
    const [confirm, closedCount] = await Promise.all([
      citizen.client.post(`/api/complaints/${referenceId}/confirm`, {}),
      service.closeDue(new Date(doc.autoCloseAt!.getTime() + 1)),
    ]);
    expect((await ComplaintModel.findById(doc._id).lean())?.status).toBe('CLOSED');
    expect(await ComplaintEventModel.countDocuments({ complaintId: doc._id, toStatus: 'CLOSED' })).toBe(1);
    expect(Number(confirm.status === 200) + closedCount).toBe(1);
  });
});

describe('job lock lease (one runner across instances)', () => {
  it('grants the lease to one owner until it expires', async () => {
    const t0 = new Date('2026-12-01T10:00:00Z');
    expect(await acquireLease('auto-close', 'a', t0, 10 * MINUTE)).toBe(true);
    expect(await acquireLease('auto-close', 'b', new Date(t0.getTime() + MINUTE), 10 * MINUTE)).toBe(false);
    expect(await acquireLease('auto-close', 'b', new Date(t0.getTime() + 10 * MINUTE), 10 * MINUTE)).toBe(true);
  });

  it('only one of many simultaneous callers wins', async () => {
    const t0 = new Date('2026-12-01T10:00:00Z');
    const wins = await Promise.all(Array.from({ length: 20 }, (_, i) => acquireLease('auto-close', `n${i}`, t0, MINUTE)));
    expect(wins.filter(Boolean)).toHaveLength(1);
  });
});
