import mongoose from 'mongoose';
// Side-effect imports register every model, so the role covers each collection the app uses.
import '../src/modules/admin/admin-event.model.js';
import '../src/modules/attachments/attachment.model.js';
import '../src/modules/auth/otp.model.js';
import '../src/modules/auth/refresh-token.model.js';
import '../src/modules/auth/session.model.js';
import '../src/modules/catalog/category.model.js';
import '../src/modules/catalog/department.model.js';
import '../src/modules/complaint-events/complaint-event.model.js';
import '../src/modules/complaint-events/complaint-note.model.js';
import '../src/modules/complaints/complaint.model.js';
import '../src/modules/users/user.model.js';

type Db = InstanceType<typeof mongoose.mongo.Db>;

export const APP_ROLE = 'grievanceApp';

/** Append-only collections (C4): the app may read and insert, never update or remove. */
export const APPEND_ONLY_COLLECTIONS = ['complaint_events', 'complaint_notes', 'attachments', 'admin_events'] as const;
/** Collections used through the raw driver rather than a Mongoose model. */
const RAW_COLLECTIONS = ['rate_limits', 'counters', 'job_locks'];

const READ_INSERT = ['find', 'insert', 'createCollection', 'createIndex', 'listIndexes'];
const READ_WRITE = [...READ_INSERT, 'update', 'remove'];

export interface Privilege {
  resource: { db: string; collection: string };
  actions: string[];
}

/**
 * Per-collection grants only. A database-wide grant (`collection: ''`) would silently include update/remove on the
 * event log, because MongoDB privileges are additive.
 */
export function buildAppRolePrivileges(db: string): Privilege[] {
  const modelCollections = mongoose.modelNames().map((n) => mongoose.model(n).collection.collectionName);
  const all = [...new Set([...modelCollections, ...RAW_COLLECTIONS])].sort();
  return all.map((collection) => ({
    resource: { db, collection },
    actions: (APPEND_ONLY_COLLECTIONS as readonly string[]).includes(collection) ? READ_INSERT : READ_WRITE,
  }));
}

export type RoleResult = 'would-create' | 'would-update' | 'created' | 'updated';

/** Idempotent: creates the role, or brings an existing one back to exactly these privileges. */
export async function applyAppRole(db: Db, opts: { dryRun: boolean }): Promise<RoleResult> {
  const info = (await db.command({ rolesInfo: APP_ROLE })) as { roles: unknown[] };
  const exists = info.roles.length > 0;
  if (opts.dryRun) return exists ? 'would-update' : 'would-create';
  const privileges = buildAppRolePrivileges(db.databaseName);
  if (exists) {
    await db.command({ updateRole: APP_ROLE, privileges, roles: [] });
    return 'updated';
  }
  await db.command({ createRole: APP_ROLE, privileges, roles: [] });
  return 'created';
}
