import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import type { DepartmentAdminDto, OfficerDto } from '@grievance/shared';
import type { AppDeps } from '../../app.js';
import { AppError, Errors } from '../../lib/errors.js';
import { maskMobile } from '../../lib/mask.js';
import { inTransaction } from '../../lib/transaction.js';
import { hashPassword, meetsPasswordPolicy } from '../auth/password.js';
import { createTokenService, type AuthContext } from '../auth/token.service.js';
import { catalogRepository } from '../catalog/catalog.repository.js';
import type { DepartmentDoc } from '../catalog/department.model.js';
import { complaintRepository } from '../complaints/complaint.repository.js';
import { userRepository, type User } from '../users/user.repository.js';
import { adminEventRepository, type AdminChanges } from './admin-event.repository.js';

const isDuplicateKey = (err: unknown) => (err as { code?: number } | null)?.code === 11000;

const toDepartmentDto = (d: DepartmentDoc): DepartmentAdminDto => ({
  id: d._id.toString(),
  code: d.code,
  name: { en: d.name.en, hi: d.name.hi },
  active: d.active,
});

const toOfficerDto = (u: User): OfficerDto => ({
  id: u._id.toString(),
  name: u.name,
  mobileMasked: maskMobile(u.mobile),
  departmentId: u.departmentId ? u.departmentId.toString() : null,
  active: !u.disabledAt,
  mustChangePassword: u.mustChangePassword,
});

/** 20 URL-safe random characters; regenerated in the (vanishingly rare) case it trips the password policy. */
function temporaryPassword(ctx: { mobile: string; name: string }): string {
  for (;;) {
    const candidate = randomBytes(15).toString('base64url');
    if (meetsPasswordPolicy(candidate, { role: 'OFFICER', ...ctx })) return candidate;
  }
}

/**
 * Department and officer management (plan 03 H8, H9, ADR-0006). Every change and its `admin_events` row are written in
 * one transaction (C5). Officer names and mobiles never go into the event.
 */
export function createAdminService(deps: AppDeps) {
  const tokens = createTokenService(deps);
  const now = () => deps.clock.now();
  const log = deps.logger;
  const actor = (auth: AuthContext) => new mongoose.Types.ObjectId(auth.userId);

  return {
    async listDepartments(): Promise<DepartmentAdminDto[]> {
      return (await catalogRepository.listDepartments()).map(toDepartmentDto);
    },

    async createDepartment(auth: AuthContext, input: { code: string; name: { en: string; hi: string } }): Promise<DepartmentAdminDto> {
      const at = now();
      try {
        const dept = await inTransaction(async (session) => {
          const d = await catalogRepository.createDepartment(input, session);
          await adminEventRepository.append(
            {
              action: 'DEPARTMENT_CREATED',
              actorId: actor(auth),
              targetType: 'DEPARTMENT',
              targetId: d._id,
              changes: { code: d.code, nameEn: d.name.en, nameHi: d.name.hi, active: true },
              createdAt: at,
            },
            session,
          );
          return d;
        });
        log.info({ event: 'department_created', code: dept.code }, 'department created');
        return toDepartmentDto(dept);
      } catch (err) {
        if (isDuplicateKey(err)) throw Errors.conflict();
        throw err;
      }
    },

    async updateDepartment(auth: AuthContext, id: string, input: { name?: { en: string; hi: string }; active?: boolean }): Promise<DepartmentAdminDto> {
      const existing = await catalogRepository.findDepartmentById(id);
      if (!existing) throw Errors.notFound();
      const changes: AdminChanges = {};
      if (input.name && (input.name.en !== existing.name.en || input.name.hi !== existing.name.hi)) {
        changes.nameEn = input.name.en;
        changes.nameHi = input.name.hi;
      }
      if (input.active !== undefined && input.active !== existing.active) changes.active = input.active;
      if (Object.keys(changes).length === 0) return toDepartmentDto(existing);
      const at = now();
      const updated = await inTransaction(async (session) => {
        const d = await catalogRepository.updateDepartment(existing._id, { ...(input.name ? { name: input.name } : {}), ...(input.active !== undefined ? { active: input.active } : {}) }, session);
        await adminEventRepository.append(
          { action: 'DEPARTMENT_UPDATED', actorId: actor(auth), targetType: 'DEPARTMENT', targetId: existing._id, changes, createdAt: at },
          session,
        );
        return d!;
      });
      log.info({ event: 'department_updated', code: updated.code, fields: Object.keys(changes) }, 'department updated');
      return toDepartmentDto(updated);
    },

    async listOfficers(filter: { departmentId?: string; active?: boolean }): Promise<OfficerDto[]> {
      return (await userRepository.listOfficers(filter)).map(toOfficerDto);
    },

    async createOfficer(
      auth: AuthContext,
      input: { name: string; mobile: string; departmentId: string },
    ): Promise<{ officer: OfficerDto; temporaryPassword: string }> {
      const department = await catalogRepository.findActiveDepartmentById(input.departmentId);
      if (!department) throw Errors.validation([{ path: 'departmentId', issue: 'UNKNOWN_DEPARTMENT' }]);
      if (await userRepository.findByMobile(input.mobile)) throw Errors.conflict();
      const password = temporaryPassword({ mobile: input.mobile, name: input.name });
      const passwordHash = await hashPassword(password);
      const at = now();
      const id = new mongoose.Types.ObjectId();
      try {
        const officer = await inTransaction(async (session) => {
          const u = await userRepository.createOfficer({ _id: id, name: input.name, mobile: input.mobile, passwordHash, departmentId: department._id }, session);
          await adminEventRepository.append(
            { action: 'OFFICER_CREATED', actorId: actor(auth), targetType: 'OFFICER', targetId: id, changes: { departmentId: department._id, active: true }, createdAt: at },
            session,
          );
          return u;
        });
        log.info({ event: 'officer_created', officerId: id.toString(), mobile: maskMobile(input.mobile) }, 'officer created');
        return { officer: toOfficerDto(officer), temporaryPassword: password };
      } catch (err) {
        if (isDuplicateKey(err)) throw Errors.conflict();
        throw err;
      }
    },

    /** Move and/or (de)activate. Any change revokes every session: the access JWT carries the department (H9). */
    async updateOfficer(auth: AuthContext, id: string, input: { departmentId?: string; active?: boolean }): Promise<OfficerDto> {
      const officer = await userRepository.findOfficerById(id);
      if (!officer) throw Errors.notFound();
      const changes: AdminChanges = {};
      const set: { departmentId?: mongoose.Types.ObjectId; disabledAt?: Date | null } = {};
      if (input.departmentId !== undefined && input.departmentId !== officer.departmentId?.toString()) {
        const department = await catalogRepository.findActiveDepartmentById(input.departmentId);
        if (!department) throw Errors.validation([{ path: 'departmentId', issue: 'UNKNOWN_DEPARTMENT' }]);
        changes.departmentId = department._id;
        set.departmentId = department._id;
      }
      const active = !officer.disabledAt;
      if (input.active !== undefined && input.active !== active) {
        changes.active = input.active;
        set.disabledAt = input.active ? null : now();
      }
      if (Object.keys(changes).length === 0) return toOfficerDto(officer);
      const leaving = changes.departmentId !== undefined || changes.active === false;
      if (leaving && (await complaintRepository.hasOpenWork(officer._id))) throw new AppError('OFFICER_HAS_OPEN_WORK', 409);

      const at = now();
      // Revoke before and after the write, so no session survives a crash in between (H9).
      await tokens.revokeAllForUser(officer._id);
      const updated = await inTransaction(async (session) => {
        const u = await userRepository.updateOfficer(officer._id, set, session);
        await adminEventRepository.append(
          { action: 'OFFICER_UPDATED', actorId: actor(auth), targetType: 'OFFICER', targetId: officer._id, changes, createdAt: at },
          session,
        );
        return u!;
      });
      await tokens.revokeAllForUser(officer._id);
      log.info({ event: 'officer_updated', officerId: id, fields: Object.keys(changes) }, 'officer updated; sessions revoked');
      return toOfficerDto(updated);
    },
  };
}

export type AdminService = ReturnType<typeof createAdminService>;
