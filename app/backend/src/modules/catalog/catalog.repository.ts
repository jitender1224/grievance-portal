import mongoose, { type ClientSession } from 'mongoose';
import { CategoryModel, type CategoryDoc } from './category.model.js';
import { DepartmentModel, type DepartmentDoc } from './department.model.js';

/** Read side of the catalog. Writes happen only in the seed migration (scripts/seed-catalog-core.ts). */
export const catalogRepository = {
  listActiveCategories(): Promise<CategoryDoc[]> {
    return CategoryModel.find({ active: true }).sort({ code: 1 }).lean<CategoryDoc[]>().exec();
  },

  findActiveCategory(code: string): Promise<CategoryDoc | null> {
    return CategoryModel.findOne({ code, active: true }).lean<CategoryDoc>().exec();
  },

  findActiveDepartmentById(id: mongoose.Types.ObjectId | string): Promise<DepartmentDoc | null> {
    if (!mongoose.isValidObjectId(id)) return Promise.resolve(null);
    return DepartmentModel.findOne({ _id: id, active: true }).lean<DepartmentDoc>().exec();
  },

  listDepartments(filter: { id?: string } = {}): Promise<DepartmentDoc[]> {
    const q = filter.id ? { _id: new mongoose.Types.ObjectId(filter.id) } : {};
    return DepartmentModel.find(q).sort({ code: 1 }).lean<DepartmentDoc[]>().exec();
  },

  findDepartmentById(id: string): Promise<DepartmentDoc | null> {
    if (!mongoose.isValidObjectId(id)) return Promise.resolve(null);
    return DepartmentModel.findById(id).lean<DepartmentDoc>().exec();
  },

  /** Admin console writes (plan 03 H8); always inside the transaction that appends the admin event. */
  async createDepartment(doc: { code: string; name: { en: string; hi: string } }, session: ClientSession): Promise<DepartmentDoc> {
    const [created] = await DepartmentModel.create([{ ...doc, active: true }], { session });
    return created!.toObject() as DepartmentDoc;
  },

  updateDepartment(
    id: mongoose.Types.ObjectId,
    set: { name?: { en: string; hi: string }; active?: boolean },
    session: ClientSession,
  ): Promise<DepartmentDoc | null> {
    return DepartmentModel.findOneAndUpdate({ _id: id }, { $set: set }, { session, returnDocument: 'after' }).lean<DepartmentDoc>().exec();
  },

  findActiveDepartmentByCode(code: string): Promise<DepartmentDoc | null> {
    return DepartmentModel.findOne({ code, active: true }).lean<DepartmentDoc>().exec();
  },
};
