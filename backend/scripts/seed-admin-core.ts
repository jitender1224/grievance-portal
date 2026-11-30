import { mobileSchema } from '@grievance/shared';
import { hashPassword, meetsPasswordPolicy } from '../src/modules/auth/password.js';
import { userRepository } from '../src/modules/users/user.repository.js';

export type SeedResult = 'would-create' | 'created' | 'exists';

/**
 * Idempotent first-admin seed (P6, standing rule 2). Assumes an open connection to a local DB;
 * the CLI wrapper enforces the local-only rule before connecting.
 */
export async function seedAdmin(input: { mobile: string; name: string; password: string; dryRun: boolean }): Promise<SeedResult> {
  const mobile = mobileSchema.parse(input.mobile);
  const name = input.name.trim();
  if (name.length < 2 || name.length > 100) throw new Error('Name must be 2-100 characters');
  if (!meetsPasswordPolicy(input.password, { role: 'ADMIN', mobile, name })) {
    throw new Error('Password does not meet the staff password policy (15-64 chars, not common, no name/mobile)');
  }

  const existing = await userRepository.findByMobile(mobile);
  if (existing) {
    if (existing.role !== 'ADMIN') throw new Error('Mobile already belongs to a non-admin account; refusing to change it');
    return 'exists';
  }
  if (input.dryRun) return 'would-create';
  await userRepository.createAdmin({ name, mobile, passwordHash: await hashPassword(input.password) });
  return 'created';
}
