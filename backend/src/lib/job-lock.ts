import mongoose from 'mongoose';

interface LockDoc {
  _id: string;
  owner: string;
  leaseUntil: Date;
}

const isDuplicateKey = (err: unknown) => (err as { code?: number } | null)?.code === 11000;

/**
 * Lease-based lock in MongoDB (`job_locks`) so only one API instance runs a job at a time (DESIGN.md section 2).
 * Returns true when `owner` holds the lease until `now + leaseMs`. A crashed holder is replaced once its lease ends.
 */
export async function acquireLease(name: string, owner: string, now: Date, leaseMs: number): Promise<boolean> {
  const locks = mongoose.connection.collection<LockDoc>('job_locks');
  try {
    const doc = await locks.findOneAndUpdate(
      { _id: name, $or: [{ leaseUntil: { $lte: now } }, { owner }] },
      { $set: { owner, leaseUntil: new Date(now.getTime() + leaseMs) } },
      { upsert: true, returnDocument: 'after' },
    );
    return doc?.owner === owner;
  } catch (err) {
    if (isDuplicateKey(err)) return false; // someone else holds an unexpired lease
    throw err;
  }
}
