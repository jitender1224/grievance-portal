import { describe, expect, it } from 'vitest';
import { isLocalMongo } from '../src/lib/db.js';
import { UserModel } from '../src/modules/users/user.model.js';
import { seedAdmin } from '../scripts/seed-admin-core.js';
import { STAFF_PASSWORD, TestClient, buildApp, fakeMobile, useTestDb } from './helpers.js';

useTestDb();

describe('seed-admin (P6, standing rules 2-3)', () => {
  it('does nothing in --dry-run', async () => {
    const mobile = fakeMobile();
    const result = await seedAdmin({ mobile, name: 'First Admin', password: STAFF_PASSWORD, dryRun: true });
    expect(result).toBe('would-create');
    expect(await UserModel.countDocuments()).toBe(0);
  });

  it('creates a verified admin that must change password, and is idempotent', async () => {
    const mobile = fakeMobile();
    expect(await seedAdmin({ mobile, name: 'First Admin', password: STAFF_PASSWORD, dryRun: false })).toBe('created');
    expect(await seedAdmin({ mobile, name: 'First Admin', password: 'another-long-passphrase', dryRun: false })).toBe('exists');
    const admins = await UserModel.find({ role: 'ADMIN' }).lean();
    expect(admins).toHaveLength(1);
    expect(admins[0]).toMatchObject({ mobileVerified: true, mustChangePassword: true });

    const { app } = buildApp();
    const login = await new TestClient(app).post('/api/auth/login', { mobile, password: STAFF_PASSWORD });
    expect(login.status).toBe(200);
    expect(login.body.user).toMatchObject({ role: 'ADMIN', mustChangePassword: true });
  });

  it('refuses a mobile that already belongs to a non-admin', async () => {
    const mobile = fakeMobile();
    await UserModel.create({ role: 'CITIZEN', name: 'C', mobile: `+91${mobile}`, passwordHash: 'x', mobileVerified: true });
    await expect(seedAdmin({ mobile, name: 'Admin', password: STAFF_PASSWORD, dryRun: false })).rejects.toThrow(/non-admin/);
  });

  it('refuses a staff password under 15 characters or on the common list', async () => {
    await expect(seedAdmin({ mobile: fakeMobile(), name: 'Admin', password: 'fourteen-chars', dryRun: false })).rejects.toThrow(/policy/);
  });

  it('recognises only local MongoDB hosts', () => {
    expect(isLocalMongo('mongodb://localhost:27017/g?replicaSet=rs0')).toBe(true);
    expect(isLocalMongo('mongodb://user:pw@127.0.0.1:27017/g')).toBe(true);
    expect(isLocalMongo('mongodb://[::1]:27017/g')).toBe(true);
    expect(isLocalMongo('mongodb://db.prod.example.gov.in:27017/g')).toBe(false);
    expect(isLocalMongo('mongodb://localhost:27017,db2.example.com:27017/g')).toBe(false);
    expect(isLocalMongo('mongodb+srv://cluster0.example.mongodb.net/g')).toBe(false);
    expect(isLocalMongo('mongodb://localhost.evil.com:27017/g')).toBe(false);
  });
});
