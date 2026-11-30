import { describe, expect, it } from 'vitest';
import { ComplaintModel } from '../src/modules/complaints/complaint.model.js';
import { AttachmentModel } from '../src/modules/attachments/attachment.model.js';
import { UserModel } from '../src/modules/users/user.model.js';
import { assertSeedAllowed, seedDemo } from '../scripts/seed-demo-core.js';
import { verifyAllChains } from '../scripts/verify-events-core.js';
import { TestClient, buildApp, listFiles, testConfig, useTestDb } from './helpers.js';

useTestDb();

describe('npm run seed - demo personas and sample grievances (plan 04 J2)', () => {
  it('dry-run reports what it would create and writes nothing', async () => {
    const ctx = buildApp();
    const res = await seedDemo(ctx.deps, { dryRun: true });
    expect(res.accounts.map((a) => [a.persona, a.result])).toEqual([
      ['Meena', 'would-create'],
      ['Rakesh', 'would-create'],
      ['Anita', 'would-create'],
    ]);
    expect(res.accounts.every((a) => a.password === null)).toBe(true);
    expect(await UserModel.countDocuments()).toBe(0);
    expect(await ComplaintModel.countDocuments()).toBe(0);
    expect(listFiles(ctx.uploadDir)).toEqual([]);
  });

  it('creates three working accounts with one-time random passwords, and sample grievances through the real services', async () => {
    const ctx = buildApp();
    const res = await seedDemo(ctx.deps, { dryRun: false });
    expect(res.accounts.map((a) => [a.persona, a.role, a.result])).toEqual([
      ['Meena', 'CITIZEN', 'created'],
      ['Rakesh', 'OFFICER', 'created'],
      ['Anita', 'ADMIN', 'created'],
    ]);
    for (const a of res.accounts) {
      expect(a.password).toMatch(/^\S{20}$/);
      const login = await new TestClient(ctx.app).post('/api/auth/login', { mobile: a.mobile, password: a.password });
      expect(login.status).toBe(200);
      expect(login.body.user).toMatchObject({ role: a.role, mustChangePassword: false });
    }
    const stored = await UserModel.find().lean();
    expect(JSON.stringify(stored)).not.toMatch(/aadhaar/i);
    for (const a of res.accounts) expect(JSON.stringify(stored)).not.toContain(a.password!);

    const statuses = (await ComplaintModel.find().lean()).map((c) => c.status).sort();
    expect(statuses).toEqual(['ASSIGNED', 'ASSIGNED', 'ASSIGNED', 'CLOSED', 'IN_PROGRESS', 'RESOLVED', 'SUBMITTED']);
    expect(res.grievances).toBe(7);
    expect(await AttachmentModel.countDocuments()).toBe(1);
    expect(listFiles(ctx.uploadDir)).toHaveLength(1);
    expect(await verifyAllChains()).toEqual({ checked: 7, broken: [] });

    // One sample is overdue for the officer queue.
    const rakesh = res.accounts.find((a) => a.persona === 'Rakesh')!;
    const officer = new TestClient(ctx.app);
    await officer.post('/api/auth/login', { mobile: rakesh.mobile, password: rakesh.password });
    expect((await officer.get('/api/complaints?overdue=true')).body.items).toHaveLength(1);
  });

  it('is idempotent: a second run skips existing accounts (no new password) and adds no grievances', async () => {
    const ctx = buildApp();
    await seedDemo(ctx.deps, { dryRun: false });
    const again = await seedDemo(ctx.deps, { dryRun: false });
    expect(again.accounts.map((a) => [a.result, a.password])).toEqual([
      ['exists', null],
      ['exists', null],
      ['exists', null],
    ]);
    expect(again.grievances).toBe(0);
    expect(await ComplaintModel.countDocuments()).toBe(7);
    expect(await UserModel.countDocuments()).toBe(3);
  });

  it('refuses production and non-local databases (standing rule 3)', () => {
    expect(() => assertSeedAllowed(testConfig({ nodeEnv: 'production', mongoUri: 'mongodb://localhost:27017/x' }))).toThrow(/production/);
    expect(() => assertSeedAllowed(testConfig({ nodeEnv: 'development', mongoUri: 'mongodb://db.example.com:27017/x' }))).toThrow(/non-local/);
    expect(() => assertSeedAllowed(testConfig({ nodeEnv: 'development', mongoUri: 'mongodb://127.0.0.1:27017/x' }))).not.toThrow();
  });
});
