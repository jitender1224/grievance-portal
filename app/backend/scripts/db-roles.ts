/**
 * Usage: npm run db:roles -- [--dry-run]
 * Creates/updates the `grievanceApp` MongoDB role (append-only layer 3, DESIGN.md section 3). Local DB only;
 * the connecting user needs userAdmin rights. Assigning the role to the app user is an ops step.
 */
import { parseArgs } from 'node:util';
import mongoose from 'mongoose';
import { loadConfig } from '../src/config/env.js';
import { connectDb, disconnectDb } from '../src/lib/db.js';
import { APP_ROLE, applyAppRole, buildAppRolePrivileges } from './db-roles-core.js';
import { requireLocalTarget } from './local-db.js';

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { 'dry-run': { type: 'boolean', default: false } } });
  const config = loadConfig();
  requireLocalTarget(config.mongoUri, 'db-roles');
  await connectDb(config.mongoUri);
  try {
    const db = mongoose.connection.db!;
    if (values['dry-run']) {
      for (const p of buildAppRolePrivileges(db.databaseName)) console.log(`  ${p.resource.collection}: ${p.actions.join(', ')}`);
    }
    console.log(`db-roles: ${APP_ROLE} ${await applyAppRole(db, { dryRun: values['dry-run'] })}`);
  } finally {
    await disconnectDb();
  }
}

main().catch((err: unknown) => {
  console.error(`db-roles failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
