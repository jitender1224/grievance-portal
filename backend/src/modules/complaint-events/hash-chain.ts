import { createHash } from 'node:crypto';
import type mongoose from 'mongoose';
import { canonicalJson } from '../../lib/canonical-json.js';

export const GENESIS_HASH = '0'.repeat(64);

export const sha256Hex = (value: string): string => createHash('sha256').update(value, 'utf8').digest('hex');

/** The hashed part of an event: everything except `_id` and `hash` itself (plan 02 G14). */
export interface HashedEventFields {
  complaintId: mongoose.Types.ObjectId;
  seq: number;
  type: string;
  fromStatus?: string | null;
  toStatus?: string | null;
  actorId?: mongoose.Types.ObjectId | null;
  actorRole: string;
  reasonCode?: string | null;
  noteId?: mongoose.Types.ObjectId | null;
  noteSha256?: string | null;
  metadata?: {
    departmentId?: mongoose.Types.ObjectId | null;
    fromDepartmentId?: mongoose.Types.ObjectId | null;
    attachmentId?: mongoose.Types.ObjectId | null;
  } | null;
  createdAt: Date;
  prevHash: string;
}

export function eventHash(e: HashedEventFields): string {
  const { complaintId, seq, type, fromStatus, toStatus, actorId, actorRole, reasonCode, noteId, noteSha256, metadata, createdAt, prevHash } = e;
  const hashed = { complaintId, seq, type, fromStatus, toStatus, actorId, actorRole, reasonCode, noteId, noteSha256, metadata, createdAt };
  return sha256Hex(prevHash + canonicalJson(hashed));
}

export type ChainProblem = 'SEQUENCE_GAP' | 'PREV_HASH_MISMATCH' | 'HASH_MISMATCH' | 'NOTE_MISMATCH';
export type ChainResult = { ok: true } | { ok: false; seq: number; problem: ChainProblem };

/**
 * Verifies one complaint's events, sorted by seq (layer 4). `noteTexts` (noteId hex -> current text) also checks
 * that each referenced note still matches the hash recorded in its event.
 */
export function verifyChain(events: (HashedEventFields & { hash: string })[], noteTexts?: Map<string, string>): ChainResult {
  let prev = GENESIS_HASH;
  for (const [i, e] of events.entries()) {
    if (e.seq !== i + 1) return { ok: false, seq: e.seq, problem: 'SEQUENCE_GAP' };
    if (e.prevHash !== prev) return { ok: false, seq: e.seq, problem: 'PREV_HASH_MISMATCH' };
    if (eventHash(e) !== e.hash) return { ok: false, seq: e.seq, problem: 'HASH_MISMATCH' };
    if (noteTexts && e.noteId) {
      const text = noteTexts.get(e.noteId.toHexString());
      if (text === undefined || sha256Hex(text) !== e.noteSha256) return { ok: false, seq: e.seq, problem: 'NOTE_MISMATCH' };
    }
    prev = e.hash;
  }
  return { ok: true };
}
