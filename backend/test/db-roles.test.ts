import { existsSync } from 'node:fs';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { APP_ROLE, applyAppRole, buildAppRolePrivileges } from '../scripts/db-roles-core.js';

/**
 * Layer 3 of the append-only design (DESIGN.md section 3, G13): even a bug or injected query running as the
 * app's DB user cannot update or delete events. Needs its own auth-enabled replica set.
 */
const ROOT = { user: 'root-test', pwd: 'root-test-password-0123456789' };
const APP = { user: 'grievance-app', pwd: 'app-test-password-0123456789' };
const DB = 'grievance_roles_test';

const { MongoClient } = mongoose.mongo;
type MongoClient = InstanceType<typeof MongoClient>;

let replSet: MongoMemoryReplSet;
let root: MongoClient;

beforeAll(async () => {
  const systemBinary = process.env.MONGOMS_SYSTEM_BINARY ?? '/usr/bin/mongod';
  replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger', auth: { enable: true, customRootName: ROOT.user, customRootPwd: ROOT.pwd } },
    ...(existsSync(systemBinary) ? { binary: { systemBinary } } : {}),
  });
  root = await MongoClient.connect(replSet.getUri(), { auth: { username: ROOT.user, password: ROOT.pwd }, authSource: 'admin' });
});

afterAll(async () => {
  await root?.close();
  await replSet?.stop();
});

describe('grievanceApp DB role (find + insert only on history)', () => {
  it('dry-run creates nothing; apply is idempotent', async () => {
    const db = root.db(DB);
    expect(await applyAppRole(db, { dryRun: true })).toBe('would-create');
    const roles = (await db.command({ rolesInfo: APP_ROLE })) as { roles: unknown[] };
    expect(roles.roles).toHaveLength(0);
    expect(await applyAppRole(db, { dryRun: false })).toBe('created');
    expect(await applyAppRole(db, { dryRun: false })).toBe('updated');
  });

  it('never grants update or remove on the append-only collections, and never a database-wide grant', () => {
    const privileges = buildAppRolePrivileges(DB);
    const covered = privileges.map((p) => p.resource.collection);
    for (const c of ['complaint_events', 'complaint_notes', 'attachments', 'admin_events']) expect(covered).toContain(c);
    for (const p of privileges) {
      expect(p.resource.collection).not.toBe('');
      if (['complaint_events', 'complaint_notes', 'attachments', 'admin_events'].includes(p.resource.collection)) {
        expect(p.actions).not.toContain('update');
        expect(p.actions).not.toContain('remove');
      }
    }
  });

  it('the app user can insert and read events but update/delete fail with Unauthorized; complaints stay writable', async () => {
    const db = root.db(DB);
    await applyAppRole(db, { dryRun: false });
    await db.command({ createUser: APP.user, pwd: APP.pwd, roles: [{ role: APP_ROLE, db: DB }] });

    const app = await MongoClient.connect(replSet.getUri(), { auth: { username: APP.user, password: APP.pwd }, authSource: DB });
    try {
      const events = app.db(DB).collection('complaint_events');
      const { insertedId } = await events.insertOne({ type: 'CREATED', seq: 1 });
      expect(await events.findOne({ _id: insertedId })).toMatchObject({ type: 'CREATED' });
      await expect(events.updateOne({ _id: insertedId }, { $set: { type: 'COMMENT' } })).rejects.toThrow(/not authorized/i);
      await expect(events.deleteOne({ _id: insertedId })).rejects.toThrow(/not authorized/i);
      await expect(app.db(DB).collection('complaint_notes').updateOne({}, { $set: { text: 'x' } })).rejects.toThrow(/not authorized/i);

      const complaints = app.db(DB).collection('complaints');
      const c = await complaints.insertOne({ status: 'SUBMITTED' });
      expect((await complaints.updateOne({ _id: c.insertedId }, { $set: { status: 'ASSIGNED' } })).modifiedCount).toBe(1);
    } finally {
      await app.close();
    }
  });
});
