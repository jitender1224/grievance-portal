import mongoose from 'mongoose';

interface CounterDoc {
  _id: string;
  seq: number;
}

const isDuplicateKey = (err: unknown) => (err as { code?: number } | null)?.code === 11000;

/**
 * Atomic single-document `$inc` (DESIGN.md section 4): collision-free across any number of API instances.
 * Deliberately not part of any transaction, so a failed creation leaves a gap instead of a write-conflict storm.
 */
export async function nextSeq(name: string): Promise<number> {
  const counters = mongoose.connection.collection<CounterDoc>('counters');
  const inc = () => counters.findOneAndUpdate({ _id: name }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' });
  let doc: CounterDoc | null;
  try {
    doc = await inc();
  } catch (err) {
    // Two first upserts of a new counter can race; the loser retries once and then finds the document.
    if (!isDuplicateKey(err)) throw err;
    doc = await inc();
  }
  if (!doc) throw new Error(`counter ${name} returned no document`);
  return doc.seq;
}
