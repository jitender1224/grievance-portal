import mongoose from 'mongoose';
import { z } from 'zod';
import { categoryCodeSchema } from '@grievance/shared';
import { CategoryModel } from '../src/modules/catalog/category.model.js';
import { DepartmentModel } from '../src/modules/catalog/department.model.js';

const { trusted } = mongoose;

const name = z.strictObject({ en: z.string().trim().min(2).max(100), hi: z.string().trim().min(2).max(100) });
const catalogSchema = z.strictObject({
  departments: z.array(z.strictObject({ code: categoryCodeSchema, name })).min(1),
  categories: z.array(z.strictObject({ code: categoryCodeSchema, name, departmentCode: categoryCodeSchema.nullable() })).min(1),
});
export type CatalogInput = z.infer<typeof catalogSchema>;

export interface Counts {
  created: number;
  updated: number;
  deactivated: number;
  unchanged: number;
}
export interface SeedCatalogSummary {
  departments: Counts;
  categories: Counts;
}

const zero = (): Counts => ({ created: 0, updated: 0, deactivated: 0, unchanged: 0 });
const sameName = (a: { en: string; hi: string }, b: { en: string; hi: string }) => a.en === b.en && a.hi === b.hi;

export function loadCatalogFile(json: string): CatalogInput {
  return catalogSchema.parse(JSON.parse(json));
}

/**
 * Category -> department map migration (DESIGN.md section 6, standing rule 2): idempotent, upserts by `code`,
 * never deletes - entries missing from the file are deactivated. `dryRun` reports the same counts and writes nothing.
 * Assumes an open connection; the CLI enforces local-only (standing rule 3).
 */
export async function seedCatalog(raw: CatalogInput, opts: { dryRun: boolean }): Promise<SeedCatalogSummary> {
  const input = catalogSchema.parse(raw);
  const deptCodes = new Set(input.departments.map((d) => d.code));
  for (const c of input.categories) {
    if (c.departmentCode !== null && !deptCodes.has(c.departmentCode)) {
      throw new Error(`category ${c.code} points at unknown department ${c.departmentCode}`);
    }
  }
  const dupes = (codes: string[]) => codes.filter((c, i) => codes.indexOf(c) !== i);
  const dup = [...dupes(input.departments.map((d) => d.code)), ...dupes(input.categories.map((c) => c.code))];
  if (dup.length) throw new Error(`duplicate codes: ${dup.join(', ')}`);

  const summary: SeedCatalogSummary = { departments: zero(), categories: zero() };
  const deptIds = new Map<string, mongoose.Types.ObjectId | null>();

  for (const d of input.departments) {
    const existing = await DepartmentModel.findOne({ code: d.code }).lean();
    if (!existing) {
      summary.departments.created += 1;
      deptIds.set(d.code, opts.dryRun ? null : (await DepartmentModel.create({ code: d.code, name: d.name, active: true }))._id);
      continue;
    }
    deptIds.set(d.code, existing._id);
    if (sameName(existing.name, d.name) && existing.active) {
      summary.departments.unchanged += 1;
    } else {
      summary.departments.updated += 1;
      if (!opts.dryRun) await DepartmentModel.updateOne({ _id: existing._id }, { $set: { name: d.name, active: true } });
    }
  }

  for (const c of input.categories) {
    const departmentId = c.departmentCode === null ? null : (deptIds.get(c.departmentCode) ?? null);
    const existing = await CategoryModel.findOne({ code: c.code }).lean();
    if (!existing) {
      summary.categories.created += 1;
      if (!opts.dryRun) await CategoryModel.create({ code: c.code, name: c.name, departmentId, active: true });
      continue;
    }
    const sameDept = String(existing.departmentId ?? null) === String(departmentId);
    if (sameName(existing.name, c.name) && existing.active && sameDept && !(opts.dryRun && c.departmentCode && !departmentId)) {
      summary.categories.unchanged += 1;
    } else {
      summary.categories.updated += 1;
      if (!opts.dryRun) await CategoryModel.updateOne({ _id: existing._id }, { $set: { name: c.name, departmentId, active: true } });
    }
  }

  const staleDepts = { code: trusted({ $nin: [...deptCodes] }), active: true };
  const staleCats = { code: trusted({ $nin: input.categories.map((c) => c.code) }), active: true };
  if (opts.dryRun) {
    summary.departments.deactivated = await DepartmentModel.countDocuments(staleDepts);
    summary.categories.deactivated = await CategoryModel.countDocuments(staleCats);
  } else {
    summary.departments.deactivated = (await DepartmentModel.updateMany(staleDepts, { $set: { active: false } })).modifiedCount;
    summary.categories.deactivated = (await CategoryModel.updateMany(staleCats, { $set: { active: false } })).modifiedCount;
  }
  return summary;
}
