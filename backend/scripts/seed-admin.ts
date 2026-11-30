/**
 * Usage: npm run seed:admin -- --mobile <10 digits> --name "<name>" [--dry-run]
 * The password is read from a hidden prompt (or one line of piped stdin) - never from argv, never printed.
 * Refuses any non-local MongoDB host (standing rule 3).
 */
import { parseArgs } from 'node:util';
import { loadConfig } from '../src/config/env.js';
import { connectDb, disconnectDb, ensureIndexes, isLocalMongo, mongoHosts } from '../src/lib/db.js';
import { maskMobile } from '../src/lib/mask.js';
import { readHidden } from './prompt.js';
import { seedAdmin } from './seed-admin-core.js';

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { mobile: { type: 'string' }, name: { type: 'string' }, 'dry-run': { type: 'boolean', default: false } },
  });
  if (!values.mobile || !values.name) throw new Error('--mobile and --name are required');

  const config = loadConfig();
  console.log(`Target MongoDB host(s): ${mongoHosts(config.mongoUri).join(', ')}`);
  if (!isLocalMongo(config.mongoUri)) {
    throw new Error('Refusing to seed a non-local database (standing rule 3). Use the audited ops procedure.');
  }

  const password = await readHidden('Admin password (hidden): ');
  if (!values['dry-run']) {
    const confirm = await readHidden('Repeat password: ');
    if (confirm !== password) throw new Error('Passwords do not match');
  }

  await connectDb(config.mongoUri);
  try {
    await ensureIndexes();
    const result = await seedAdmin({ mobile: values.mobile, name: values.name, password, dryRun: values['dry-run'] });
    console.log(`seed-admin: ${result} (mobile ${maskMobile(values.mobile)})${values['dry-run'] ? ' [dry-run]' : ''}`);
  } finally {
    await disconnectDb();
  }
}

main().catch((err: unknown) => {
  console.error(`seed-admin failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
