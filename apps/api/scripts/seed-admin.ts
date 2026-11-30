/**
 * Usage: npm run seed:admin -w apps/api -- --mobile <10 digits> --name "<name>" [--dry-run]
 * The password is read from a hidden prompt (or one line of piped stdin) - never from argv, never printed.
 * Refuses any non-local MongoDB host (standing rule 3).
 */
import { parseArgs } from 'node:util';
import { loadConfig } from '../src/config/env.js';
import { connectDb, disconnectDb, ensureIndexes, isLocalMongo, mongoHosts } from '../src/lib/db.js';
import { maskMobile } from '../src/lib/mask.js';
import { seedAdmin } from './seed-admin-core.js';

let pipedLines: Promise<string[]> | undefined;
/** Non-TTY stdin is read once; each prompt then takes the next line (password, then confirmation). */
function nextPipedLine(): Promise<string> {
  pipedLines ??= new Promise((resolve) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => (data += chunk));
    process.stdin.on('end', () => resolve(data.split(/\r?\n/)));
  });
  return pipedLines.then((lines) => lines.shift() ?? '');
}

function readHidden(prompt: string): Promise<string> {
  const { stdin, stdout } = process;
  if (!stdin.isTTY) return nextPipedLine();
  return new Promise((resolve, reject) => {
    stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let value = '';
    const onData = (ch: string) => {
      if (ch === '\u0003') {
        stdin.setRawMode(false);
        reject(new Error('Cancelled'));
      } else if (ch === '\r' || ch === '\n') {
        stdin.setRawMode(false);
        stdin.pause();
        stdin.off('data', onData);
        stdout.write('\n');
        resolve(value);
      } else if (ch === '\u007f') {
        value = value.slice(0, -1);
      } else {
        value += ch;
      }
    };
    stdin.on('data', onData);
  });
}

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
