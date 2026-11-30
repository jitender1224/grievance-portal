import { isLocalMongo, mongoHosts } from '../src/lib/db.js';

/** Standing rule 3: print the target host first, and refuse anything that is not a local database. */
export function requireLocalTarget(uri: string, script: string): void {
  console.log(`Target MongoDB host(s): ${mongoHosts(uri).join(', ')}`);
  if (!isLocalMongo(uri)) {
    throw new Error(`Refusing to run ${script} against a non-local database (standing rule 3). Use the audited ops procedure.`);
  }
}
