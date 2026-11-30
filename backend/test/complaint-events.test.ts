import mongoose from 'mongoose';
import { describe, expect, it, vi } from 'vitest';
import { ComplaintEventModel } from '../src/modules/complaint-events/complaint-event.model.js';
import { complaintEventRepository } from '../src/modules/complaint-events/complaint-event.repository.js';
import { ComplaintNoteModel } from '../src/modules/complaint-events/complaint-note.model.js';
import { GENESIS_HASH, verifyChain } from '../src/modules/complaint-events/hash-chain.js';
import { ComplaintModel } from '../src/modules/complaints/complaint.model.js';
import { verifyAllChains } from '../scripts/verify-events-core.js';
import { NOTE, buildApp, fileComplaint, loginAs, seedTestCatalog, useTestDb } from './helpers.js';

useTestDb();

async function withHistory() {
  const { water } = await seedTestCatalog();
  const ctx = buildApp();
  const citizen = await loginAs(ctx.app, 'CITIZEN');
  const officer = await loginAs(ctx.app, 'OFFICER', { departmentId: water });
  const { referenceId } = await fileComplaint(citizen.client);
  await officer.client.post(`/api/complaints/${referenceId}/start`, { note: NOTE });
  const complaint = (await ComplaintModel.findOne({ referenceId }).lean())!;
  return { ctx, citizen, officer, referenceId, complaint };
}

describe('ComplaintEvent append-only enforcement (C4, DESIGN.md section 3 layer 2: Mongoose hooks)', () => {
  const blocked: [string, (id: mongoose.Types.ObjectId) => Promise<unknown>][] = [
    ['updateOne', (id) => ComplaintEventModel.updateOne({ _id: id }, { $set: { type: 'COMMENT' } })],
    ['updateMany', () => ComplaintEventModel.updateMany({}, { $set: { type: 'COMMENT' } })],
    ['findOneAndUpdate', (id) => ComplaintEventModel.findOneAndUpdate({ _id: id }, { $set: { type: 'COMMENT' } })],
    ['findByIdAndUpdate', (id) => ComplaintEventModel.findByIdAndUpdate(id, { $set: { type: 'COMMENT' } })],
    ['replaceOne', (id) => ComplaintEventModel.replaceOne({ _id: id }, { type: 'COMMENT' })],
    ['findOneAndReplace', (id) => ComplaintEventModel.findOneAndReplace({ _id: id }, { type: 'COMMENT' })],
    ['deleteOne', (id) => ComplaintEventModel.deleteOne({ _id: id })],
    ['deleteMany', () => ComplaintEventModel.deleteMany({})],
    ['findOneAndDelete', (id) => ComplaintEventModel.findOneAndDelete({ _id: id })],
    ['findByIdAndDelete', (id) => ComplaintEventModel.findByIdAndDelete(id)],
    ['bulkWrite update', (id) => ComplaintEventModel.bulkWrite([{ updateOne: { filter: { _id: id }, update: { $set: { type: 'COMMENT' } } } }])],
    ['bulkWrite delete', (id) => ComplaintEventModel.bulkWrite([{ deleteOne: { filter: { _id: id } } }])],
    [
      'document save after change',
      async (id) => {
        const doc = await ComplaintEventModel.findById(id).orFail();
        doc.set('type', 'COMMENT');
        return doc.save();
      },
    ],
    ['document deleteOne', async (id) => (await ComplaintEventModel.findById(id).orFail()).deleteOne()],
  ];

  it.each(blocked)('%s throws and leaves the event untouched', async (_op, run) => {
    const { complaint } = await withHistory();
    const event = (await ComplaintEventModel.findOne({ complaintId: complaint._id }).sort({ seq: 1 }).lean())!;
    await expect(run(event._id)).rejects.toThrow(/append-only/);
    const after = await ComplaintEventModel.collection.findOne({ _id: event._id });
    expect(after?.type).toBe('CREATED');
    expect(await ComplaintEventModel.countDocuments({ complaintId: complaint._id })).toBe(3);
  });

  it('repository exposes only append and find methods (layer 1)', () => {
    const names = Object.keys(complaintEventRepository);
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) expect(name).toMatch(/^(append|find)/);
  });

  it('complaint notes cannot be updated or deleted through the app either', async () => {
    const { complaint } = await withHistory();
    const note = (await ComplaintNoteModel.findOne({ complaintId: complaint._id }).lean())!;
    await expect(ComplaintNoteModel.updateOne({ _id: note._id }, { $set: { text: 'changed' } })).rejects.toThrow(/append-only/);
    await expect(ComplaintNoteModel.deleteOne({ _id: note._id })).rejects.toThrow(/append-only/);
  });
});

describe('hash chain (layer 4)', () => {
  it('links every event to the previous one from a genesis hash and verifies clean data', async () => {
    const { complaint } = await withHistory();
    const events = await ComplaintEventModel.find({ complaintId: complaint._id }).sort({ seq: 1 }).lean();
    expect(events.map((e) => e.seq)).toEqual([1, 2, 3]);
    expect(events[0]!.prevHash).toBe(GENESIS_HASH);
    expect(events[1]!.prevHash).toBe(events[0]!.hash);
    expect(events[2]!.prevHash).toBe(events[1]!.hash);
    expect(verifyChain(events)).toEqual({ ok: true });
    expect(await verifyAllChains()).toEqual({ checked: 1, broken: [] });
  });

  it('detects a direct database edit, a deleted event and an edited note', async () => {
    const { complaint, referenceId } = await withHistory();
    const raw = ComplaintEventModel.collection;
    await raw.updateOne({ complaintId: complaint._id, seq: 2 }, { $set: { toStatus: 'RESOLVED' } });
    expect(await verifyAllChains()).toEqual({ checked: 1, broken: [{ referenceId, seq: 2, problem: 'HASH_MISMATCH' }] });

    await raw.updateOne({ complaintId: complaint._id, seq: 2 }, { $set: { toStatus: 'ASSIGNED' } });
    expect((await verifyAllChains()).broken).toEqual([]);

    await raw.deleteOne({ complaintId: complaint._id, seq: 2 });
    expect((await verifyAllChains()).broken).toEqual([{ referenceId, seq: 3, problem: 'SEQUENCE_GAP' }]);
  });

  it('detects a note whose text no longer matches the hash recorded in the event', async () => {
    const { complaint, referenceId } = await withHistory();
    await ComplaintNoteModel.collection.updateOne({ complaintId: complaint._id }, { $set: { text: 'rewritten history' } });
    expect((await verifyAllChains()).broken).toEqual([{ referenceId, seq: 3, problem: 'NOTE_MISMATCH' }]);
  });
});

describe('atomicity: state change + event in one transaction (C5)', () => {
  it('if the event insert fails, the status change and the note are rolled back', async () => {
    const { officer, referenceId, complaint } = await withHistory();
    const spy = vi.spyOn(complaintEventRepository, 'append').mockRejectedValueOnce(new Error('disk full'));
    const res = await officer.client.post(`/api/complaints/${referenceId}/resolve`, { note: NOTE });
    spy.mockRestore();
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe('INTERNAL_ERROR');
    const after = await ComplaintModel.findById(complaint._id).lean();
    expect(after).toMatchObject({ status: 'IN_PROGRESS', version: complaint.version });
    expect(await ComplaintNoteModel.countDocuments({ complaintId: complaint._id })).toBe(1); // only the start note
  });

  it('every complaint state matches the last event of its trail', async () => {
    const { complaint } = await withHistory();
    const last = await ComplaintEventModel.findOne({ complaintId: complaint._id }).sort({ seq: -1 }).lean();
    expect(last?.toStatus).toBe(complaint.status);
  });
});
