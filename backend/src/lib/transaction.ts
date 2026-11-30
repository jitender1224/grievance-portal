import mongoose, { type ClientSession } from 'mongoose';

/**
 * Runs `fn` in one MongoDB transaction (DESIGN.md section 3: state change + event are atomic).
 * The driver retries transient errors (e.g. write conflicts) by re-running `fn`, so `fn` must only
 * use conditional writes and must not have side effects outside the session.
 */
export async function inTransaction<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(() => fn(session), {
      readConcern: { level: 'snapshot' },
      writeConcern: { w: 'majority' },
    });
  } finally {
    await session.endSession();
  }
}
