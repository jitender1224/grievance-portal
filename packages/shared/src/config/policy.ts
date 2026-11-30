import { z } from 'zod';

/**
 * Single source for every tunable product rule (DESIGN.md section 2, ADR-0003).
 * No env override: change a value here, with review.
 */
const policySchema = z.strictObject({
  /** Citizen pushbacks allowed after a resolution. */
  MAX_PUSHBACKS: z.number().int().min(0),
  /** Days after RESOLVED before the system auto-closes. */
  AUTO_CLOSE_DAYS: z.number().int().positive(),
  /** Days after ASSIGNED before a complaint is flagged overdue (display only, no escalation). */
  OVERDUE_DAYS: z.number().int().positive(),
  /** Consecutive failed logins before the account locks (standing rule A4). */
  MAX_LOGIN_ATTEMPTS: z.number().int().positive(),
});

export const POLICY = Object.freeze(
  policySchema.parse({
    MAX_PUSHBACKS: 1,
    AUTO_CLOSE_DAYS: 7,
    OVERDUE_DAYS: 7,
    MAX_LOGIN_ATTEMPTS: 5,
  }),
);

export const { MAX_PUSHBACKS, AUTO_CLOSE_DAYS, OVERDUE_DAYS, MAX_LOGIN_ATTEMPTS } = POLICY;
