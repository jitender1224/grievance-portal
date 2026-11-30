import { mobileSchema } from '@grievance/shared';
import { hashPassword, meetsPasswordPolicy } from '../src/modules/auth/password.js';
import { catalogRepository } from '../src/modules/catalog/catalog.repository.js';
import { userRepository } from '../src/modules/users/user.repository.js';
import type { SeedResult } from './seed-admin-core.js';

/**
 * Idempotent local officer seed (plan 02 G5), mirroring seed-admin: verified mobile, must change password,
 * bound to one active department. Assumes an open connection; the CLI enforces local-only.
 */
export async function seedOfficer(input: {
  mobile: string;
  name: string;
  departmentCode: string;
  password: string;
  dryRun: boolean;
}): Promise<SeedResult> {
  const mobile = mobileSchema.parse(input.mobile);
  const name = input.name.trim();
  if (name.length < 2 || name.length > 100) throw new Error('Name must be 2-100 characters');
  const department = await catalogRepository.findActiveDepartmentByCode(input.departmentCode);
  if (!department) throw new Error(`No active department with code ${input.departmentCode}`);
  if (!meetsPasswordPolicy(input.password, { role: 'OFFICER', mobile, name })) {
    throw new Error('Password does not meet the staff password policy (15-64 chars, not common, no name/mobile)');
  }

  const existing = await userRepository.findByMobile(mobile);
  if (existing) {
    if (existing.role !== 'OFFICER' || existing.departmentId?.toString() !== department._id.toString()) {
      throw new Error('Mobile already belongs to another account or department; refusing to change it');
    }
    return 'exists';
  }
  if (input.dryRun) return 'would-create';
  await userRepository.createOfficer({ name, mobile, departmentId: department._id, passwordHash: await hashPassword(input.password) });
  return 'created';
}
