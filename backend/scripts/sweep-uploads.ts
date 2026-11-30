/**
 * Usage: npm run sweep:uploads -- [--dry-run] [--older-than-hours 24]
 * Deletes orphaned upload files (no attachment record). Local databases only (standing rule 3).
 */
import { parseArgs } from 'node:util';
import { loadConfig } from '../src/config/env.js';
import { connectDb, disconnectDb } from '../src/lib/db.js';
import { LocalDiskStorage } from '../src/modules/attachments/storage.js';
import { requireLocalTarget } from './local-db.js';
import { sweepOrphans } from './sweep-uploads-core.js';

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { 'dry-run': { type: 'boolean', default: false }, 'older-than-hours': { type: 'string', default: '24' } } });
  const hours = Number(values['older-than-hours']);
  if (!Number.isFinite(hours) || hours < 1) throw new Error('--older-than-hours must be >= 1');
  const config = loadConfig();
  requireLocalTarget(config.mongoUri, 'sweep-uploads');
  await connectDb(config.mongoUri);
  try {
    const result = await sweepOrphans(new LocalDiskStorage(config.uploadDir), { dryRun: values['dry-run'], olderThanMs: hours * 3_600_000, now: new Date() });
    console.log(`sweep-uploads${values['dry-run'] ? ' [dry-run]' : ''}: scanned ${result.scanned}, orphans ${result.orphans.length}, removed ${result.removed}`);
  } finally {
    await disconnectDb();
  }
}

main().catch((err: unknown) => {
  console.error(`sweep-uploads failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
