/**
 * Usage: npm run seed:catalog -- [--file scripts/data/catalog.json] [--dry-run]
 * Idempotent category -> department migration (DESIGN.md section 6). Local databases only (standing rule 3).
 */
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { loadConfig } from '../src/config/env.js';
import { connectDb, disconnectDb, ensureIndexes } from '../src/lib/db.js';
import { requireLocalTarget } from './local-db.js';
import { loadCatalogFile, seedCatalog } from './seed-catalog-core.js';

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { file: { type: 'string', default: new URL('./data/catalog.json', import.meta.url).pathname }, 'dry-run': { type: 'boolean', default: false } },
  });
  const catalog = loadCatalogFile(readFileSync(values.file, 'utf8'));
  const config = loadConfig();
  requireLocalTarget(config.mongoUri, 'seed-catalog');
  await connectDb(config.mongoUri);
  try {
    await ensureIndexes();
    const summary = await seedCatalog(catalog, { dryRun: values['dry-run'] });
    console.log(`seed-catalog${values['dry-run'] ? ' [dry-run]' : ''}: ${JSON.stringify(summary)}`);
  } finally {
    await disconnectDb();
  }
}

main().catch((err: unknown) => {
  console.error(`seed-catalog failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
