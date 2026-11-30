import { describe, expect, it } from 'vitest';
import { CategoryModel } from '../src/modules/catalog/category.model.js';
import { DepartmentModel } from '../src/modules/catalog/department.model.js';
import { UserModel } from '../src/modules/users/user.model.js';
import { loadCatalogFile, seedCatalog, type CatalogInput } from '../scripts/seed-catalog-core.js';
import { seedOfficer } from '../scripts/seed-officer-core.js';
import { STAFF_PASSWORD, TestClient, buildApp, fakeMobile, loginAs, seedTestCatalog, useTestDb } from './helpers.js';

useTestDb();

const catalog: CatalogInput = {
  departments: [
    { code: 'WATER', name: { en: 'Water Supply', hi: 'जल आपूर्ति' } },
    { code: 'ROADS', name: { en: 'Roads', hi: 'सड़कें' } },
  ],
  categories: [
    { code: 'WATER_SUPPLY', name: { en: 'No water', hi: 'पानी नहीं' }, departmentCode: 'WATER' },
    { code: 'POTHOLE', name: { en: 'Pothole', hi: 'गड्ढा' }, departmentCode: 'ROADS' },
    { code: 'OTHER', name: { en: 'Other', hi: 'अन्य' }, departmentCode: null },
  ],
};

describe('seed-catalog migration (G4, standing rules 2-3)', () => {
  it('writes nothing in --dry-run but reports what it would do', async () => {
    const summary = await seedCatalog(catalog, { dryRun: true });
    expect(summary).toMatchObject({ departments: { created: 2 }, categories: { created: 3 } });
    expect(await DepartmentModel.countDocuments()).toBe(0);
    expect(await CategoryModel.countDocuments()).toBe(0);
  });

  it('creates the map, is idempotent, and deactivates (never deletes) entries removed from the file', async () => {
    await seedCatalog(catalog, { dryRun: false });
    const again = await seedCatalog(catalog, { dryRun: false });
    expect(again).toMatchObject({
      departments: { created: 0, updated: 0, deactivated: 0, unchanged: 2 },
      categories: { created: 0, updated: 0, deactivated: 0, unchanged: 3 },
    });
    const roads = await DepartmentModel.findOne({ code: 'ROADS' }).lean();
    const pothole = await CategoryModel.findOne({ code: 'POTHOLE' }).lean();
    expect(pothole?.departmentId?.toString()).toBe(roads?._id.toString());
    expect((await CategoryModel.findOne({ code: 'OTHER' }).lean())?.departmentId).toBeNull();

    const smaller: CatalogInput = {
      departments: [catalog.departments[0]!],
      categories: [catalog.categories[0]!, catalog.categories[2]!],
    };
    const res = await seedCatalog(smaller, { dryRun: false });
    expect(res).toMatchObject({ departments: { deactivated: 1 }, categories: { deactivated: 1 } });
    expect(await DepartmentModel.countDocuments()).toBe(2);
    expect((await DepartmentModel.findOne({ code: 'ROADS' }).lean())?.active).toBe(false);
    expect((await CategoryModel.findOne({ code: 'POTHOLE' }).lean())?.active).toBe(false);
  });

  it('rejects a category pointing at an unknown department, or an unknown key', async () => {
    const bad = { ...catalog, categories: [{ code: 'X1', name: { en: 'Xyz', hi: 'Xyz' }, departmentCode: 'NOPE' }] };
    await expect(seedCatalog(bad, { dryRun: false })).rejects.toThrow(/NOPE/);
    expect(() => loadCatalogFile(JSON.stringify({ ...catalog, extra: 1 }))).toThrow();
  });

  it('ships a valid placeholder catalog file with an OTHER fallback', async () => {
    const { readFileSync } = await import('node:fs');
    const file = loadCatalogFile(readFileSync(new URL('../scripts/data/catalog.json', import.meta.url), 'utf8'));
    expect(file.categories.find((c) => c.code === 'OTHER')?.departmentCode).toBeNull();
    expect(file.categories.length).toBeGreaterThanOrEqual(10);
  });
});

describe('seed-officer (G5)', () => {
  it('creates an officer of an active department that must change password; idempotent; dry-run writes nothing', async () => {
    const { water } = await seedTestCatalog();
    const mobile = fakeMobile();
    const input = { mobile, name: 'Water Officer', departmentCode: 'WATER', password: STAFF_PASSWORD };
    expect(await seedOfficer({ ...input, dryRun: true })).toBe('would-create');
    expect(await UserModel.countDocuments({ role: 'OFFICER' })).toBe(0);
    expect(await seedOfficer({ ...input, dryRun: false })).toBe('created');
    expect(await seedOfficer({ ...input, dryRun: false })).toBe('exists');
    const officer = await UserModel.findOne({ role: 'OFFICER' }).lean();
    expect(officer).toMatchObject({ mobileVerified: true, mustChangePassword: true });
    expect(officer?.departmentId?.toString()).toBe(water.toString());
  });

  it('refuses an inactive or unknown department and a mobile owned by another role', async () => {
    await seedTestCatalog();
    const base = { name: 'Officer', password: STAFF_PASSWORD, dryRun: false };
    await expect(seedOfficer({ ...base, mobile: fakeMobile(), departmentCode: 'PARKS' })).rejects.toThrow(/department/);
    await expect(seedOfficer({ ...base, mobile: fakeMobile(), departmentCode: 'NOPE' })).rejects.toThrow(/department/);
    const mobile = fakeMobile();
    await UserModel.create({ role: 'CITIZEN', name: 'C', mobile: `+91${mobile}`, passwordHash: 'x', mobileVerified: true });
    await expect(seedOfficer({ ...base, mobile, departmentCode: 'WATER' })).rejects.toThrow(/another/);
  });
});

describe('GET /api/categories', () => {
  it('needs a session (401)', async () => {
    const { app } = buildApp();
    expect((await new TestClient(app).get('/api/categories')).status).toBe(401);
  });

  it('lists active categories with EN/HI names and no internal ids of inactive departments', async () => {
    await seedTestCatalog();
    const { app } = buildApp();
    const { client } = await loginAs(app, 'CITIZEN');
    const res = await client.get('/api/categories');
    expect(res.status).toBe(200);
    const codes = (res.body.items as { code: string }[]).map((c) => c.code).sort();
    expect(codes).toEqual(['OTHER', 'PARK_MAINTENANCE', 'STREETLIGHT', 'WATER_SUPPLY']);
    expect(res.body.items[0]).toEqual({ code: expect.any(String), name: { en: expect.any(String), hi: expect.any(String) } });
  });
});
