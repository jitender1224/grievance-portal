/**
 * Usage: npm run seed:officer -- --mobile <10 digits> --name "<name>" --department <CODE> [--dry-run]
 * The password is read from a hidden prompt (or piped stdin) - never from argv, never printed. Local DB only.
 */
import { parseArgs } from 'node:util';
import { loadConfig } from '../src/config/env.js';
import { connectDb, disconnectDb, ensureIndexes } from '../src/lib/db.js';
import { maskMobile } from '../src/lib/mask.js';
import { requireLocalTarget } from './local-db.js';
import { readHidden } from './prompt.js';
import { seedOfficer } from './seed-officer-core.js';

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      mobile: { type: 'string' },
      name: { type: 'string' },
      department: { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
    },
  });
  if (!values.mobile || !values.name || !values.department) throw new Error('--mobile, --name and --department are required');

  const config = loadConfig();
  requireLocalTarget(config.mongoUri, 'seed-officer');

  const password = await readHidden('Officer password (hidden): ');
  if (!values['dry-run']) {
    const confirm = await readHidden('Repeat password: ');
    if (confirm !== password) throw new Error('Passwords do not match');
  }

  await connectDb(config.mongoUri);
  try {
    await ensureIndexes();
    const result = await seedOfficer({
      mobile: values.mobile,
      name: values.name,
      departmentCode: values.department,
      password,
      dryRun: values['dry-run'],
    });
    console.log(`seed-officer: ${result} (mobile ${maskMobile(values.mobile)}, department ${values.department})${values['dry-run'] ? ' [dry-run]' : ''}`);
  } finally {
    await disconnectDb();
  }
}

main().catch((err: unknown) => {
  console.error(`seed-officer failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
