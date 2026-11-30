import mongoose from 'mongoose';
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

  findActiveDepartmentByCode(code: string): Promise<DepartmentDoc | null> {
    return DepartmentModel.findOne({ code, active: true }).lean<DepartmentDoc>().exec();
  },
};
