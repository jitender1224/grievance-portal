/**
 * Usage: npm run seed -- [--dry-run]
 * Local demo data: Meena (citizen), Rakesh (Water officer), Anita (admin) + sample grievances. Passwords are random and
 * printed ONCE here - they are not stored anywhere else. Refuses production and non-local databases.
 */
import { parseArgs } from 'node:util';
import { loadConfig } from '../src/config/env.js';
import { systemClock } from '../src/lib/clock.js';
import { connectDb, disconnectDb, ensureIndexes, mongoHosts } from '../src/lib/db.js';
import { createLogger } from '../src/lib/logger.js';
import { LocalDiskStorage } from '../src/modules/attachments/storage.js';
import { UnconfiguredOtpSender } from '../src/modules/auth/otp-sender.js';
import { assertSeedAllowed, seedDemo } from './seed-demo-core.js';

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { 'dry-run': { type: 'boolean', default: false } } });
  const config = loadConfig();
  console.log(`Target MongoDB host(s): ${mongoHosts(config.mongoUri).join(', ')}`);
  assertSeedAllowed(config);
  await connectDb(config.mongoUri);
  try {
    await ensureIndexes();
    const storage = new LocalDiskStorage(config.uploadDir);
    await storage.ensureRoot();
    const deps = { config, clock: systemClock, logger: createLogger({ level: 'warn' }), otpSender: new UnconfiguredOtpSender(), storage };
    const { accounts, grievances } = await seedDemo(deps, { dryRun: values['dry-run'] });
    console.log(`seed${values['dry-run'] ? ' [dry-run]' : ''}:`);
    for (const a of accounts) {
      console.log(`  ${a.persona.padEnd(7)} ${a.role.padEnd(8)} mobile ${a.mobile}  ${a.result}${a.password ? `  password: ${a.password}` : ''}`);
    }
    console.log(`  sample grievances created: ${grievances}`);
    if (accounts.some((a) => a.password)) console.log('  Passwords are shown only now; store them in your password manager.');
  } finally {
    await disconnectDb();
  }
}

main().catch((err: unknown) => {
  console.error(`seed failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
