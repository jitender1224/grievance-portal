import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import { formatReferenceId, isValidReferenceId, luhnCheckDigit } from '@grievance/shared';
import { nextSeq } from '../src/modules/complaints/counter.repository.js';
import { nextReferenceId } from '../src/modules/complaints/reference-id.service.js';
import { useTestDb } from './helpers.js';

useTestDb();

const at = (iso: string) => ({ now: () => new Date(iso) });

describe('reference ID format and check digit (DESIGN.md section 4, G12)', () => {
  it('computes a Luhn mod-10 digit over YYYY + NNNNNNN', () => {
    // 2026 0001234 -> digits 20260001234
    expect(luhnCheckDigit('79927398713'.slice(0, 10))).toBe(3); // classic Luhn sample 7992739871 -> 3
    const id = formatReferenceId(2026, 1234);
    expect(id).toMatch(/^GRV-2026-0001234-\d$/);
    expect(id.endsWith(`-${luhnCheckDigit('20260001234')}`)).toBe(true);
  });

  it('accepts its own IDs and rejects a typo in any digit or a malformed string', () => {
    const id = formatReferenceId(2026, 1234);
    expect(isValidReferenceId(id)).toBe(true);
    const digits = id.replace(/\D/g, '');
    for (let i = 0; i < digits.length; i++) {
      const wrong = digits.slice(0, i) + String((Number(digits[i]) + 1) % 10) + digits.slice(i + 1);
      const typo = `GRV-${wrong.slice(0, 4)}-${wrong.slice(4, 11)}-${wrong.slice(11)}`;
      expect(isValidReferenceId(typo)).toBe(false);
    }
    for (const bad of ['GRV-2026-123-4', 'grv-2026-0001234-7', 'GRV-2026-0001234-77', '', 'GRV-2026-0001234']) {
      expect(isValidReferenceId(bad)).toBe(false);
    }
  });

  it('refuses a sequence that does not fit in 7 digits (never widens silently)', () => {
    expect(() => formatReferenceId(2026, 10_000_000)).toThrow();
    expect(() => formatReferenceId(2026, 0)).toThrow();
  });
});

describe('reference ID generation (atomic per-year counter)', () => {
  it('uses the IST year: 18:30 UTC on 31 Dec is already the next year', async () => {
    expect(await nextReferenceId(at('2026-12-31T18:29:59.000Z'))).toMatch(/^GRV-2026-0000001-\d$/);
    expect(await nextReferenceId(at('2026-12-31T18:30:00.000Z'))).toMatch(/^GRV-2027-0000001-\d$/);
    expect(await nextReferenceId(at('2027-06-01T00:00:00.000Z'))).toMatch(/^GRV-2027-0000002-\d$/);
  });

  it('never hands out the same ID under heavy concurrency, including the first upsert of a year', async () => {
    const clock = at('2026-12-01T10:00:00.000Z');
    const ids = await Promise.all(Array.from({ length: 200 }, () => nextReferenceId(clock)));
    expect(new Set(ids).size).toBe(200);
    expect(ids.every(isValidReferenceId)).toBe(true);
    const counter = await mongoose.connection.collection('counters').findOne({ _id: 'complaint-2026' as never });
    expect(counter?.seq).toBe(200);
  });

  it('increments one counter document per name', async () => {
    expect(await nextSeq('complaint-2030')).toBe(1);
    expect(await nextSeq('complaint-2030')).toBe(2);
    expect(await nextSeq('complaint-2031')).toBe(1);
  });

  it('fails loudly when the yearly sequence is exhausted', async () => {
    await mongoose.connection.collection('counters').insertOne({ _id: 'complaint-2026' as never, seq: 9_999_999 });
    await expect(nextReferenceId(at('2026-12-01T10:00:00.000Z'))).rejects.toThrow(/exhausted/);
  });
});
