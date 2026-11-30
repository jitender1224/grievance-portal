/**
 * Reference IDs `GRV-YYYY-NNNNNNN-C` (DESIGN.md section 4, plan 02 G12).
 * C is a Luhn mod-10 check digit over the 11 digits YYYY + NNNNNNN, so most helpline typos are caught
 * without a database lookup. IDs are guessable by design; every lookup is still scope-checked (C1, C2).
 */
export const REFERENCE_ID_PATTERN = /^GRV-(\d{4})-(\d{7})-(\d)$/;
export const MAX_YEARLY_SEQUENCE = 9_999_999;

/** Luhn check digit for a string of decimal digits (the digit that makes `digits + check` valid). */
export function luhnCheckDigit(digits: string): number {
  if (!/^\d+$/.test(digits)) throw new Error('luhnCheckDigit expects decimal digits');
  let sum = 0;
  // Walking from the right, every second digit starting with the rightmost is doubled.
  for (let i = digits.length - 1, double = true; i >= 0; i--, double = !double) {
    let d = Number(digits[i]);
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return (10 - (sum % 10)) % 10;
}

export function formatReferenceId(year: number, seq: number): string {
  if (!Number.isInteger(year) || year < 2000 || year > 9999) throw new Error('Invalid reference year');
  if (!Number.isInteger(seq) || seq < 1 || seq > MAX_YEARLY_SEQUENCE) throw new Error('Reference sequence out of range');
  const yyyy = String(year);
  const nnnnnnn = String(seq).padStart(7, '0');
  return `GRV-${yyyy}-${nnnnnnn}-${luhnCheckDigit(yyyy + nnnnnnn)}`;
}

/** Format and check digit. Use for typo detection before any DB query. */
export function isValidReferenceId(value: string): boolean {
  const m = REFERENCE_ID_PATTERN.exec(value);
  if (!m) return false;
  return luhnCheckDigit(m[1]! + m[2]!) === Number(m[3]);
}
