import { MAX_YEARLY_SEQUENCE, formatReferenceId } from '@grievance/shared';
import type { Clock } from '../../lib/clock.js';
import { nextSeq } from './counter.repository.js';

const istYear = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric' });

/** `GRV-YYYY-NNNNNNN-C` with the year in IST (DESIGN.md section 4, G12). */
export async function nextReferenceId(clock: Clock): Promise<string> {
  const year = Number(istYear.format(clock.now()));
  const seq = await nextSeq(`complaint-${year}`);
  if (seq > MAX_YEARLY_SEQUENCE) {
    throw new Error(`reference sequence for ${year} exhausted (${MAX_YEARLY_SEQUENCE}); hand out blocks or widen the format via ADR`);
  }
  return formatReferenceId(year, seq);
}
