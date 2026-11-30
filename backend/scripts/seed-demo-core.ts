import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import mongoose from 'mongoose';
import { CONSENT_VERSION, mobileSchema, type Role } from '@grievance/shared';
import type { AppDeps } from '../src/app.js';
import type { AppConfig } from '../src/config/env.js';
import { isLocalMongo } from '../src/lib/db.js';
import { hashPassword, meetsPasswordPolicy } from '../src/modules/auth/password.js';
import type { AuthContext } from '../src/modules/auth/token.service.js';
import { catalogRepository } from '../src/modules/catalog/catalog.repository.js';
import { ComplaintModel } from '../src/modules/complaints/complaint.model.js';
import { createComplaintService } from '../src/modules/complaints/complaint.service.js';
import { userRepository } from '../src/modules/users/user.repository.js';
import { loadCatalogFile, seedCatalog } from './seed-catalog-core.js';

/** Fictitious demo personas (plan 04). Fake mobiles in the 90000010xx range; never real people. */
const PERSONAS = [
  { persona: 'Meena', name: 'Meena Sharma', role: 'CITIZEN', mobile: '9000001001', department: null },
  { persona: 'Rakesh', name: 'Rakesh Verma', role: 'OFFICER', mobile: '9000001002', department: 'WATER' },
  { persona: 'Anita', name: 'Anita Desai', role: 'ADMIN', mobile: '9000001003', department: null },
] as const;

const DAY = 24 * 3_600_000;
const SAMPLE_PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');

export interface SeedAccount {
  persona: string;
  role: Role;
  mobile: string;
  result: 'would-create' | 'created' | 'exists';
  /** Printed once by the CLI; null when the account already existed or in dry-run. Never stored. */
  password: string | null;
}

/** Standing rule 3: local, non-production databases only. */
export function assertSeedAllowed(config: AppConfig): void {
  if (config.nodeEnv === 'production') throw new Error('Refusing to seed demo data with NODE_ENV=production');
  if (!isLocalMongo(config.mongoUri)) throw new Error('Refusing to seed a non-local database (standing rule 3)');
}

function randomPassword(ctx: { role: Role; mobile: string; name: string }): string {
  for (;;) {
    const candidate = randomBytes(15).toString('base64url');
    if (meetsPasswordPolicy(candidate, ctx)) return candidate;
  }
}

const authOf = (id: mongoose.Types.ObjectId, role: Role, departmentId: mongoose.Types.ObjectId | null): AuthContext => ({
  userId: id.toString(),
  role,
  departmentId: departmentId ? departmentId.toString() : null,
  familyId: 'seed-demo',
  mustChangePassword: false,
});

/**
 * Idempotent local demo seed (`npm run seed`): the catalog, Meena / Rakesh / Anita, and seven sample grievances in
 * different stages, created through the real complaint service so events, notes and hash chains are genuine.
 * Existing accounts are skipped (their password is not changed); grievances are added only while Meena has none.
 */
export async function seedDemo(deps: AppDeps, opts: { dryRun: boolean }): Promise<{ accounts: SeedAccount[]; grievances: number }> {
  const catalog = loadCatalogFile(readFileSync(new URL('./data/catalog.json', import.meta.url), 'utf8'));
  await seedCatalog(catalog, { dryRun: opts.dryRun });

  const accounts: SeedAccount[] = [];
  const ids: Record<string, { id: mongoose.Types.ObjectId; departmentId: mongoose.Types.ObjectId | null }> = {};
  for (const p of PERSONAS) {
    const mobile = mobileSchema.parse(p.mobile);
    const existing = await userRepository.findByMobile(mobile);
    if (existing) {
      if (existing.role !== p.role) throw new Error(`${p.persona}: mobile already used by another role; refusing to change it`);
      accounts.push({ persona: p.persona, role: p.role, mobile: p.mobile, result: 'exists', password: null });
      ids[p.persona] = { id: existing._id, departmentId: existing.departmentId ?? null };
      continue;
    }
    if (opts.dryRun) {
      accounts.push({ persona: p.persona, role: p.role, mobile: p.mobile, result: 'would-create', password: null });
      continue;
    }
    const department = p.department ? await catalogRepository.findActiveDepartmentByCode(p.department) : null;
    if (p.department && !department) throw new Error(`department ${p.department} missing after catalog seed`);
    const password = randomPassword({ role: p.role, mobile, name: p.name });
    const user = await userRepository.createDemoUser({
      role: p.role,
      name: p.name,
      mobile,
      passwordHash: await hashPassword(password),
      departmentId: department?._id ?? null,
      consentVersion: p.role === 'CITIZEN' ? CONSENT_VERSION : null,
      now: deps.clock.now(),
    });
    accounts.push({ persona: p.persona, role: p.role, mobile: p.mobile, result: 'created', password });
    ids[p.persona] = { id: user._id, departmentId: user.departmentId ?? null };
  }

  if (opts.dryRun) return { accounts, grievances: 0 };
  const meena = ids.Meena!;
  if ((await ComplaintModel.countDocuments({ citizenId: meena.id })) > 0) return { accounts, grievances: 0 };

  const citizen = authOf(meena.id, 'CITIZEN', null);
  const officer = authOf(ids.Rakesh!.id, 'OFFICER', ids.Rakesh!.departmentId);
  const service = createComplaintService(deps);
  const file = (categoryCode: string, title: string, description: string, location: string, upload?: { buffer: Buffer; originalname: string }) =>
    service.create(citizen, { categoryCode, title, description, location }, upload);
  const note = 'Site inspected by the ward engineer; crew scheduled.';

  await file('WATER_NO_SUPPLY', 'No water supply since Monday', 'Our lane has had no piped water supply since Monday morning.', 'Ward 7, Shastri Nagar, 110052', {
    buffer: SAMPLE_PDF,
    originalname: 'water-bill.pdf',
  });
  const leak = await file('WATER_LEAKAGE', 'Pipeline leaking near the bus stop', 'A large leak near the bus stop is flooding the road every morning.', 'Ward 7, Main Road bus stop');
  await service.act(officer, leak.referenceId, 'start', { note });
  const dirty = await file('WATER_QUALITY', 'Muddy water from the tap', 'The tap water has been brown and smells bad for two days.', 'Ward 9, Gandhi Colony, H-block');
  await service.act(officer, dirty.referenceId, 'start', { note });
  await service.act(officer, dirty.referenceId, 'resolve', { note: 'Flushed the line and replaced the broken valve.' });
  await file('STREETLIGHT', 'Streetlights off on the whole street', 'All streetlights on our street have been off for a week.', 'Ward 3, Nehru Marg');
  await file('OTHER', 'Noise from a construction site at night', 'Construction work continues past midnight next to our building.', 'Ward 5, Lake View Road');
  const done = await file('WATER_NO_SUPPLY', 'Low water pressure in the evening', 'Water pressure drops to almost nothing after 6 pm every day.', 'Ward 7, Shastri Nagar, 110052');
  await service.act(officer, done.referenceId, 'start', { note });
  await service.act(officer, done.referenceId, 'resolve', { note: 'Booster pump repaired; pressure is normal again.' });
  await service.act(citizen, done.referenceId, 'confirm', {});
  // Anita's samples: the Unrouted complaint (OTHER) above and the audit trail all of this produces.
  // An old complaint, so the officer queue shows one overdue item (> OVERDUE_DAYS).
  const old = createComplaintService({ ...deps, clock: { now: () => new Date(deps.clock.now().getTime() - 9 * DAY) } });
  await old.create(citizen, {
    categoryCode: 'WATER_LEAKAGE',
    title: 'Overflowing water tank in the park',
    description: 'The public water tank in the park overflows every night and floods the path.',
    location: 'Ward 7, Shastri Nagar park',
  });
  return { accounts, grievances: 7 };
}
