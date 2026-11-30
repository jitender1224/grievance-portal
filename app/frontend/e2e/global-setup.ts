import { execFile, execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { promisify } from 'node:util';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const BIN = (name: string) => join(ROOT, 'node_modules/.bin', name);
// Async on purpose: a blocking exec would stop this process reading mongod's output pipe, and mongod would stall.
const run = promisify(execFile);
const API_PORT = 18443;
const WEB_PORT = 15173;

async function waitFor(url: string, timeoutMs = 60_000): Promise<void> {
  const until = Date.now() + timeoutMs;
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'; // local self-signed cert, setup process only
  while (Date.now() < until) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`timed out waiting for ${url}`);
}

/**
 * Starts an isolated stack for the persona journeys: in-memory replica set, throwaway TLS cert and upload dir, the demo
 * seed (passwords captured from its one-time output), the API, and `vite preview` of the production build.
 */
export default async function globalSetup(): Promise<() => Promise<void>> {
  const dir = mkdtempSync(join(tmpdir(), 'grv-e2e-'));
  const key = join(dir, 'key.pem');
  const cert = join(dir, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1', '-keyout', key, '-out', cert], { stdio: 'ignore' });

  const systemBinary = process.env.MONGOMS_SYSTEM_BINARY ?? '/usr/bin/mongod';
  const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' }, ...(existsSync(systemBinary) ? { binary: { systemBinary } } : {}) });
  const secret = () => randomBytes(32).toString('hex');
  const env = {
    ...process.env,
    NODE_ENV: 'development',
    PORT: String(API_PORT),
    MONGODB_URI: replSet.getUri('grievance_e2e'),
    JWT_ACCESS_SECRET: secret(),
    CSRF_SECRET: secret(),
    OTP_SECRET: secret(),
    HASH_KEY_SECRET: secret(),
    CORS_ORIGINS: `https://localhost:${WEB_PORT}`,
    TRUST_PROXY_HOPS: '0',
    DEV_OTP_ENDPOINT: 'true',
    LOG_LEVEL: 'warn',
    HTTPS_KEY_PATH: key,
    HTTPS_CERT_PATH: cert,
    UPLOAD_DIR: join(dir, 'uploads'),
  };
  const backend = join(ROOT, 'backend');
  const frontend = join(ROOT, 'frontend');

  const { stdout: seedOut } = await run(BIN('tsx'), ['--conditions=source', 'scripts/seed-demo.ts'], { cwd: backend, env, encoding: 'utf8' });
  const accounts: Record<string, { mobile: string; password: string }> = {};
  for (const m of seedOut.matchAll(/^\s+(\w+)\s+\w+\s+mobile (\d+)\s+created\s+password: (\S+)$/gm)) accounts[m[1]!] = { mobile: m[2]!, password: m[3]! };
  if (Object.keys(accounts).length !== 3) throw new Error(`seed did not create the three personas:\n${seedOut}`);
  process.env.E2E_ACCOUNTS = JSON.stringify(accounts);

  const children: ChildProcess[] = [];
  children.push(spawn(BIN('tsx'), ['--conditions=source', 'src/server.ts'], { cwd: backend, env, stdio: 'inherit' }));
  await waitFor(`https://localhost:${API_PORT}/api/health`);

  await run(BIN('vite'), ['build', '--logLevel', 'warn'], { cwd: frontend, env });
  const webEnv = { ...env, WEB_PORT: String(WEB_PORT), WEB_HTTPS_KEY: key, WEB_HTTPS_CERT: cert, API_TARGET: `https://localhost:${API_PORT}` };
  children.push(spawn(BIN('vite'), ['preview', '--logLevel', 'warn'], { cwd: frontend, env: webEnv, stdio: 'inherit' }));
  await waitFor(`https://localhost:${WEB_PORT}/`);

  return async () => {
    for (const c of children) c.kill('SIGTERM');
    await replSet.stop();
    rmSync(dir, { recursive: true, force: true });
  };
}
