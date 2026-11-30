import { existsSync, utimesSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sweepOrphans } from '../scripts/sweep-uploads-core.js';
import { LocalDiskStorage } from '../src/modules/attachments/storage.js';
import { PDF } from './fixtures.js';
import { COMPLAINT_INPUT, buildApp, listFiles, loginAs, seedTestCatalog, useTestDb } from './helpers.js';

useTestDb();

describe('sweep-uploads (DESIGN.md section 5 step 6, H5)', () => {
  it('removes only old files with no attachment record; dry-run removes nothing', async () => {
    await seedTestCatalog();
    const ctx = buildApp();
    const citizen = await loginAs(ctx.app, 'CITIZEN');
    const res = await citizen.client.upload('/api/complaints', { categoryCode: 'WATER_SUPPLY', ...COMPLAINT_INPUT }, [
      { content: PDF, filename: 'a.pdf', contentType: 'application/pdf' },
    ]);
    expect(res.status).toBe(201);
    const [kept] = listFiles(ctx.uploadDir);

    const storage = new LocalDiskStorage(ctx.uploadDir);
    const oldOrphan = await storage.put(PDF);
    const freshOrphan = await storage.put(PDF);
    const old = new Date(Date.now() - 2 * 3_600_000);
    for (const f of listFiles(ctx.uploadDir)) if (f.endsWith(oldOrphan) || f === kept) utimesSync(f, old, old);

    const dry = await sweepOrphans(storage, { dryRun: true, olderThanMs: 3_600_000, now: new Date() });
    expect(dry).toEqual({ scanned: 3, orphans: [oldOrphan], removed: 0 });
    expect(listFiles(ctx.uploadDir)).toHaveLength(3);

    const real = await sweepOrphans(storage, { dryRun: false, olderThanMs: 3_600_000, now: new Date() });
    expect(real.removed).toBe(1);
    expect(existsSync(kept!)).toBe(true);
    expect(listFiles(ctx.uploadDir).some((f) => f.endsWith(freshOrphan))).toBe(true);
    expect(listFiles(ctx.uploadDir).some((f) => f.endsWith(oldOrphan))).toBe(false);
  });
});
