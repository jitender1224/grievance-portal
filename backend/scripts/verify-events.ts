/**
 * Usage: npm run verify:events -- [--ref GRV-YYYY-NNNNNNN-C]
 * Read-only hash-chain check (DESIGN.md section 3 layer 4). Exits 1 if any chain is broken. Prints the target host.
 */
import { parseArgs } from 'node:util';
import { loadConfig } from '../src/config/env.js';
import { connectDb, disconnectDb, mongoHosts } from '../src/lib/db.js';
import { verifyAdminChain, verifyAllChains } from './verify-events-core.js';

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { ref: { type: 'string' } } });
  const config = loadConfig();
  console.log(`Target MongoDB host(s): ${mongoHosts(config.mongoUri).join(', ')} (read-only)`);
  await connectDb(config.mongoUri);
  try {
    const { checked, broken } = await verifyAllChains(values.ref ? { referenceId: values.ref } : {});
    console.log(`verify-events: ${checked} complaint(s) checked, ${broken.length} broken`);
    for (const b of broken) console.log(`  BROKEN ${b.referenceId} seq ${b.seq}: ${b.problem}`);
    const admin = values.ref ? null : await verifyAdminChain();
    if (admin) {
      console.log(`verify-events: admin chain ${admin.checked} event(s), ${admin.broken ? 'BROKEN' : 'ok'}`);
      if (admin.broken) console.log(`  BROKEN admin_events seq ${admin.broken.seq}: ${admin.broken.problem}`);
    }
    if (broken.length || admin?.broken) process.exitCode = 1;
  } finally {
    await disconnectDb();
  }
}

main().catch((err: unknown) => {
  console.error(`verify-events failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
