import type { CategoryDto } from '@grievance/shared';
import { Errors } from '../../lib/errors.js';
import { catalogRepository } from './catalog.repository.js';
import type mongoose from 'mongoose';

export interface Routing {
  categoryCode: string;
  /** null = Unrouted queue (no department, or the department is inactive). */
  departmentId: mongoose.Types.ObjectId | null;
}

export function createCatalogService() {
  return {
    async listCategories(): Promise<CategoryDto[]> {
      const categories = await catalogRepository.listActiveCategories();
      return categories.map((c) => ({ code: c.code, name: { en: c.name.en, hi: c.name.hi } }));
    },

    /** Deterministic routing (DESIGN.md section 6). Unknown or inactive categories are a validation error. */
    async route(categoryCode: string): Promise<Routing> {
      const category = await catalogRepository.findActiveCategory(categoryCode);
      if (!category) throw Errors.validation([{ path: 'categoryCode', issue: 'UNKNOWN_CATEGORY' }]);
      if (!category.departmentId) return { categoryCode, departmentId: null };
      const department = await catalogRepository.findActiveDepartmentById(category.departmentId);
      return { categoryCode, departmentId: department ? department._id : null };
    },

    async requireActiveDepartment(id: string): Promise<mongoose.Types.ObjectId> {
      const department = await catalogRepository.findActiveDepartmentById(id);
      if (!department) throw Errors.validation([{ path: 'departmentId', issue: 'UNKNOWN_DEPARTMENT' }]);
      return department._id;
    },
  };
}

export type CatalogService = ReturnType<typeof createCatalogService>;
