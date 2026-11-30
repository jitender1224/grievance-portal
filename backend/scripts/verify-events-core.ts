import mongoose from 'mongoose';
import type { ComplaintEventDoc } from '../src/modules/complaint-events/complaint-event.model.js';
import { ComplaintEventModel } from '../src/modules/complaint-events/complaint-event.model.js';
import { ComplaintNoteModel } from '../src/modules/complaint-events/complaint-note.model.js';
import { verifyChain, type ChainProblem } from '../src/modules/complaint-events/hash-chain.js';
import { ComplaintModel } from '../src/modules/complaints/complaint.model.js';
import { adminEventHash, adminEventRepository } from '../src/modules/admin/admin-event.repository.js';
import { GENESIS_HASH } from '../src/modules/complaint-events/hash-chain.js';

const { trusted } = mongoose;

export interface BrokenChain {
  referenceId: string;
  seq: number;
  problem: ChainProblem | 'MISSING_COMPLAINT';
}

/**
 * Read-only tamper check (append-only layer 4): recomputes every complaint's hash chain and each referenced note's
 * sha256. Also reports events whose complaint document has disappeared.
 */
export async function verifyAllChains(opts: { referenceId?: string } = {}): Promise<{ checked: number; broken: BrokenChain[] }> {
  const broken: BrokenChain[] = [];
  let checked = 0;
  const seen = new Set<string>();
  const complaints = ComplaintModel.find(opts.referenceId ? { referenceId: opts.referenceId } : {}, { referenceId: 1 }).lean().cursor();
  for await (const c of complaints) {
    checked += 1;
    seen.add(c._id.toHexString());
    const events = await ComplaintEventModel.find({ complaintId: c._id }).sort({ seq: 1 }).lean<ComplaintEventDoc[]>();
    const noteIds = events.flatMap((e) => (e.noteId ? [e.noteId] : []));
    const notes = noteIds.length ? await ComplaintNoteModel.find({ _id: trusted({ $in: noteIds }) }).lean() : [];
    const result = verifyChain(events, new Map(notes.map((n) => [n._id.toHexString(), n.text])));
    if (!result.ok) broken.push({ referenceId: c.referenceId, seq: result.seq, problem: result.problem });
  }
  if (!opts.referenceId) {
    const ids = (await ComplaintEventModel.distinct('complaintId')) as mongoose.Types.ObjectId[];
    for (const id of ids) {
      if (!seen.has(id.toHexString())) broken.push({ referenceId: `complaint:${id.toHexString()}`, seq: 0, problem: 'MISSING_COMPLAINT' });
    }
  }
  return { checked, broken };
}

/** Verifies the single global `admin_events` chain (ADR-0006): contiguous seq, links and recomputed hashes. */
export async function verifyAdminChain(): Promise<{ checked: number; broken: { seq: number; problem: ChainProblem } | null }> {
  const events = await adminEventRepository.findAllInOrder();
  let prev = GENESIS_HASH;
  for (const [i, e] of events.entries()) {
    if (e.seq !== i + 1) return { checked: events.length, broken: { seq: e.seq, problem: 'SEQUENCE_GAP' } };
    if (e.prevHash !== prev) return { checked: events.length, broken: { seq: e.seq, problem: 'PREV_HASH_MISMATCH' } };
    if (adminEventHash(e) !== e.hash) return { checked: events.length, broken: { seq: e.seq, problem: 'HASH_MISMATCH' } };
    prev = e.hash;
  }
  return { checked: events.length, broken: null };
}
