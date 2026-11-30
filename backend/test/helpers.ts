import { randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import type { Express } from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, inject } from 'vitest';
import type { Role } from '@grievance/shared';
import { createApp, type AppDeps } from '../src/app.js';
import type { AppConfig } from '../src/config/env.js';
import { connectDb, disconnectDb, ensureIndexes } from '../src/lib/db.js';
import { createLogger } from '../src/lib/logger.js';
import { hashPassword } from '../src/modules/auth/password.js';
import { MemoryOtpSender } from '../src/modules/auth/otp-sender.js';
import { UserModel } from '../src/modules/users/user.model.js';
import { CategoryModel } from '../src/modules/catalog/category.model.js';
import { DepartmentModel } from '../src/modules/catalog/department.model.js';
import { ComplaintModel } from '../src/modules/complaints/complaint.model.js';
import { LocalDiskStorage } from '../src/modules/attachments/storage.js';

export const ALLOWED_ORIGIN = 'https://portal.test';
export const STRONG_PASSWORD = 'river-lantern-quietly-42';
export const STAFF_PASSWORD = 'monsoon-ledger-harbour-77';

const uploadDirs: string[] = [];
/** A fresh upload root per app, outside the repo (H5). Removed when the test file finishes. */
export function makeUploadDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'grv-uploads-'));
  uploadDirs.push(dir);
  return dir;
}

/** Every regular file under `dir`, recursively. */
export function listFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .map((f) => join(dir, f))
    .filter((f) => statSync(f).isFile());
}

export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    uploadDir: overrides.uploadDir ?? makeUploadDir(),
    nodeEnv: 'test',
    port: 0,
    mongoUri: 'unused-in-tests',
    jwtAccessSecret: 'test-jwt-secret-0123456789abcdef0123456789',
    csrfSecret: 'test-csrf-secret-0123456789abcdef012345678',
    otpSecret: 'test-otp-secret-0123456789abcdef0123456789',
    hashKeySecret: 'test-hash-secret-0123456789abcdef012345678',
    corsOrigins: [ALLOWED_ORIGIN],
    trustProxyHops: 0,
    devOtpEndpoint: false,
    logLevel: 'info',
    ...overrides,
  };
}

/** Controllable clock so expiry / lockout tests never sleep. */
export class TestClock {
  private current = new Date('2026-12-01T10:00:00.000Z').getTime();
  now = (): Date => new Date(this.current);
  advance(ms: number): void {
    this.current += ms;
  }
}

export const MINUTE = 60_000;

/** Captures every log line the app writes. */
export class LogCapture extends Writable {
  readonly lines: string[] = [];
  override _write(chunk: Buffer, _enc: string, done: () => void): void {
    this.lines.push(...chunk.toString('utf8').split('\n').filter(Boolean));
    done();
  }
  get text(): string {
    return this.lines.join('\n');
  }
}

export interface TestContext {
  app: Express;
  deps: AppDeps;
  clock: TestClock;
  otp: MemoryOtpSender;
  logs: LogCapture;
  uploadDir: string;
}

export function buildApp(overrides: Partial<AppConfig> = {}): TestContext {
  const clock = new TestClock();
  const otp = new MemoryOtpSender();
  const logs = new LogCapture();
  const config = testConfig(overrides);
  const deps: AppDeps = {
    config,
    clock,
    otpSender: otp,
    logger: createLogger({ level: config.logLevel, destination: logs }),
    storage: new LocalDiskStorage(config.uploadDir),
  };
  return { app: createApp(deps), deps, clock, otp, logs, uploadDir: config.uploadDir };
}

/** Per-file database on the shared replica set; wiped before each test. */
export function useTestDb(): void {
  beforeAll(async () => {
    const url = new URL(inject('mongoUri'));
    url.pathname = `/t_${randomUUID().replaceAll('-', '')}`;
    await connectDb(url.toString());
    await ensureIndexes();
  });
  beforeEach(async () => {
    const collections = await mongoose.connection.db!.collections();
    await Promise.all(collections.map((c) => c.deleteMany({})));
  });
  afterAll(async () => {
    await mongoose.connection.db?.dropDatabase();
    await disconnectDb();
    for (const dir of uploadDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });
}

interface StoredCookie {
  value: string;
  path: string;
}

export interface ParsedCookie {
  name: string;
  value: string;
  attributes: Record<string, string | true>;
}

export function parseSetCookie(header: string): ParsedCookie {
  const [pair = '', ...attrs] = header.split(';').map((p) => p.trim());
  const eq = pair.indexOf('=');
  const attributes: Record<string, string | true> = {};
  for (const attr of attrs) {
    const i = attr.indexOf('=');
    if (i === -1) attributes[attr.toLowerCase()] = true;
    else attributes[attr.slice(0, i).toLowerCase()] = attr.slice(i + 1);
  }
  return { name: pair.slice(0, eq), value: pair.slice(eq + 1), attributes };
}

export function setCookies(res: request.Response): ParsedCookie[] {
  const raw = res.headers['set-cookie'] as unknown;
  const list = Array.isArray(raw) ? (raw as string[]) : typeof raw === 'string' ? [raw] : [];
  return list.map(parseSetCookie);
}

/**
 * Minimal browser-like client: keeps a cookie jar (Secure cookies over plain HTTP in tests),
 * always sends an allowed Origin, and attaches the CSRF token on unsafe methods.
 */
export class TestClient {
  readonly jar = new Map<string, StoredCookie>();
  csrfToken: string | undefined;

  constructor(private readonly app: Express) {}

  private cookieHeader(path: string): string {
    return [...this.jar.entries()]
      .filter(([, c]) => path.startsWith(c.path))
      .map(([name, c]) => `${name}=${c.value}`)
      .join('; ');
  }

  private store(res: request.Response): void {
    for (const c of setCookies(res)) {
      const maxAge = c.attributes['max-age'];
      const expires = c.attributes.expires;
      const expired =
        maxAge === '0' || (typeof expires === 'string' && new Date(expires).getTime() <= Date.now());
      if (expired || c.value === '') this.jar.delete(c.name);
      else this.jar.set(c.name, { value: c.value, path: String(c.attributes.path ?? '/') });
    }
  }

  cookie(name: string): string | undefined {
    return this.jar.get(name)?.value;
  }

  async fetchCsrf(): Promise<string> {
    const res = await this.get('/api/auth/csrf');
    this.csrfToken = (res.body as { csrfToken: string }).csrfToken;
    return this.csrfToken;
  }

  async get(path: string, headers: Record<string, string> = {}): Promise<request.Response> {
    const req = request(this.app)
      .get(path)
      .set('Origin', ALLOWED_ORIGIN)
      // JSON as objects, anything else (attachment downloads) as a raw Buffer.
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          if (!String(res.headers['content-type'] ?? '').includes('json')) return done(null, buf);
          try {
            done(null, JSON.parse(buf.toString('utf8')));
          } catch (err) {
            done(err as Error, undefined);
          }
        });
      });
    const cookie = this.cookieHeader(path);
    if (cookie) req.set('Cookie', cookie);
    for (const [k, v] of Object.entries(headers)) req.set(k, v);
    const res = await req;
    this.store(res);
    return res;
  }

  post(path: string, body?: unknown, opts: { csrf?: boolean; headers?: Record<string, string> } = {}): Promise<request.Response> {
    return this.send('post', path, body, opts);
  }

  patch(path: string, body?: unknown, opts: { csrf?: boolean; headers?: Record<string, string> } = {}): Promise<request.Response> {
    return this.send('patch', path, body, opts);
  }

  /** multipart/form-data POST: text fields plus zero or more files. */
  async upload(
    path: string,
    fields: Record<string, string>,
    files: { field?: string; content: Buffer; filename: string; contentType?: string }[] = [],
    opts: { csrf?: boolean } = {},
  ): Promise<request.Response> {
    if (opts.csrf !== false && !this.csrfToken) await this.fetchCsrf();
    const req = request(this.app).post(path).set('Origin', ALLOWED_ORIGIN);
    const cookie = this.cookieHeader(path);
    if (cookie) req.set('Cookie', cookie);
    if (opts.csrf !== false && this.csrfToken) req.set('X-CSRF-Token', this.csrfToken);
    for (const [k, v] of Object.entries(fields)) req.field(k, v);
    for (const f of files) {
      req.attach(f.field ?? 'attachment', f.content, { filename: f.filename, contentType: f.contentType ?? 'application/octet-stream' });
    }
    const res = await req;
    this.store(res);
    return res;
  }

  private async send(
    method: 'post' | 'patch',
    path: string,
    body?: unknown,
    opts: { csrf?: boolean; headers?: Record<string, string> } = {},
  ): Promise<request.Response> {
    if (opts.csrf !== false && !this.csrfToken) await this.fetchCsrf();
    const req = request(this.app)[method](path).set('Origin', ALLOWED_ORIGIN);
    const cookie = this.cookieHeader(path);
    if (cookie) req.set('Cookie', cookie);
    if (opts.csrf !== false && this.csrfToken) req.set('X-CSRF-Token', this.csrfToken);
    for (const [k, v] of Object.entries(opts.headers ?? {})) req.set(k, v);
    const res = await (body === undefined ? req : req.send(body as object));
    this.store(res);
    return res;
  }
}

let mobileCounter = 0;
/** Fake but valid Indian mobile numbers (10 digits starting 6-9). */
export function fakeMobile(): string {
  mobileCounter += 1;
  return `98${String(Date.now() % 1e4).padStart(4, '0')}${String(mobileCounter).padStart(4, '0')}`;
}

export async function createUser(
  role: Role,
  overrides: Partial<{
    mobile: string;
    password: string;
    name: string;
    departmentId: mongoose.Types.ObjectId | null;
    mobileVerified: boolean;
    mustChangePassword: boolean;
  }> = {},
): Promise<{ id: string; mobile: string; password: string }> {
  const mobile = overrides.mobile ?? fakeMobile();
  const password = overrides.password ?? (role === 'CITIZEN' ? STRONG_PASSWORD : STAFF_PASSWORD);
  const doc = await UserModel.create({
    role,
    name: overrides.name ?? `Test ${role.toLowerCase()}`,
    mobile: `+91${mobile}`,
    passwordHash: await hashPassword(password),
    mobileVerified: overrides.mobileVerified ?? true,
    mustChangePassword: overrides.mustChangePassword ?? false,
    preferredLanguage: 'en',
    departmentId:
      overrides.departmentId === undefined
        ? role === 'OFFICER'
          ? new mongoose.Types.ObjectId()
          : null
        : overrides.departmentId,
    consent: role === 'CITIZEN' ? { version: 'v0-draft', acceptedAt: new Date() } : undefined,
  });
  return { id: doc._id.toString(), mobile, password };
}

export async function loginAs(
  app: Express,
  role: Role,
  overrides: Parameters<typeof createUser>[1] = {},
): Promise<{ client: TestClient; user: Awaited<ReturnType<typeof createUser>> }> {
  const user = await createUser(role, overrides);
  const client = new TestClient(app);
  const res = await client.post('/api/auth/login', { mobile: user.mobile, password: user.password });
  if (res.status !== 200) throw new Error(`loginAs failed: ${res.status} ${JSON.stringify(res.body)}`);
  await client.fetchCsrf();
  return { client, user };
}

// ---------------------------------------------------------------------------------------------
// Slice 2 (plan 02): catalog fixtures and complaint helpers.

export interface TestCatalog {
  water: mongoose.Types.ObjectId;
  electricity: mongoose.Types.ObjectId;
  parks: mongoose.Types.ObjectId; // inactive department
}

/**
 * WATER_SUPPLY -> Water, STREETLIGHT -> Electricity, PARK_MAINTENANCE -> Parks (inactive, so unrouted),
 * OTHER -> no department (unrouted), RETIRED -> inactive category.
 */
export async function seedTestCatalog(): Promise<TestCatalog> {
  const [water, electricity, parks] = await DepartmentModel.create([
    { code: 'WATER', name: { en: 'Water Supply', hi: 'जल आपूर्ति' }, active: true },
    { code: 'ELECTRICITY', name: { en: 'Electricity', hi: 'विद्युत' }, active: true },
    { code: 'PARKS', name: { en: 'Parks', hi: 'उद्यान' }, active: false },
  ]);
  await CategoryModel.create([
    { code: 'WATER_SUPPLY', name: { en: 'No water supply', hi: 'पानी की आपूर्ति नहीं' }, departmentId: water!._id, active: true },
    { code: 'STREETLIGHT', name: { en: 'Streetlight not working', hi: 'स्ट्रीटलाइट खराब' }, departmentId: electricity!._id, active: true },
    { code: 'PARK_MAINTENANCE', name: { en: 'Park maintenance', hi: 'पार्क रखरखाव' }, departmentId: parks!._id, active: true },
    { code: 'OTHER', name: { en: 'Other / Not sure', hi: 'अन्य / पता नहीं' }, departmentId: null, active: true },
    { code: 'RETIRED', name: { en: 'Retired category', hi: 'पुरानी श्रेणी' }, departmentId: water!._id, active: false },
  ]);
  return { water: water!._id, electricity: electricity!._id, parks: parks!._id };
}

export const COMPLAINT_INPUT = {
  title: 'No water supply in our lane',
  description: 'There has been no piped water supply in our lane for the last three days.',
  location: 'Ward 12, near the community hall, 110001',
} as const;

export async function fileComplaint(
  client: TestClient,
  categoryCode = 'WATER_SUPPLY',
): Promise<{ referenceId: string; status: string }> {
  const res = await client.post('/api/complaints', { categoryCode, ...COMPLAINT_INPUT });
  if (res.status !== 201) throw new Error(`fileComplaint failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as { referenceId: string; status: string };
}

/** Test-only shortcut: puts a complaint straight into a state through the raw driver (bypasses the API). */
export async function forceState(referenceId: string, fields: Record<string, unknown>): Promise<void> {
  const res = await ComplaintModel.collection.updateOne({ referenceId }, { $set: fields });
  if (res.matchedCount !== 1) throw new Error(`forceState: ${referenceId} not found`);
}

export const NOTE = 'Inspected the site and scheduled the repair crew.';
export const DAY = 24 * 60 * MINUTE;
