import mongoose from 'mongoose';
import type { Language, Role, UserDto } from '@grievance/shared';
import { maskMobile } from '../../lib/mask.js';
import { UserModel, type UserDoc } from './user.model.js';

const { trusted } = mongoose;

export type User = UserDoc;

export function toUserDto(user: User): UserDto {
  return {
    id: user._id.toString(),
    name: user.name,
    role: user.role as Role,
    mobileMasked: maskMobile(user.mobile),
    preferredLanguage: user.preferredLanguage as Language,
    departmentId: user.departmentId ? user.departmentId.toString() : null,
    mustChangePassword: user.mustChangePassword,
  };
}

/** All user persistence. Takes validated, typed values only (add-api-module step 5). */
export const userRepository = {
  findByMobile(mobileE164: string): Promise<User | null> {
    return UserModel.findOne({ mobile: mobileE164 }).lean<User>().exec();
  },

  findById(id: string): Promise<User | null> {
    if (!mongoose.isValidObjectId(id)) return Promise.resolve(null);
    return UserModel.findById(id).lean<User>().exec();
  },

  async createPendingCitizen(input: {
    name: string;
    mobile: string;
    passwordHash: string;
    preferredLanguage: Language;
    consentVersion: string;
    now: Date;
    pendingExpiresAt: Date;
  }): Promise<User> {
    const doc = await UserModel.create({
      role: 'CITIZEN',
      name: input.name,
      mobile: input.mobile,
      passwordHash: input.passwordHash,
      mobileVerified: false,
      preferredLanguage: input.preferredLanguage,
      consent: { version: input.consentVersion, acceptedAt: input.now },
      pendingExpiresAt: input.pendingExpiresAt,
    });
    return doc.toObject() as User;
  },

  async updatePendingCitizen(
    id: mongoose.Types.ObjectId,
    input: { name: string; passwordHash: string; preferredLanguage: Language; consentVersion: string; now: Date; pendingExpiresAt: Date },
  ): Promise<void> {
    await UserModel.updateOne(
      { _id: id, mobileVerified: false },
      {
        $set: {
          name: input.name,
          passwordHash: input.passwordHash,
          preferredLanguage: input.preferredLanguage,
          consent: { version: input.consentVersion, acceptedAt: input.now },
          pendingExpiresAt: input.pendingExpiresAt,
        },
      },
    );
  },

  async markMobileVerified(id: mongoose.Types.ObjectId): Promise<void> {
    await UserModel.updateOne({ _id: id }, { $set: { mobileVerified: true }, $unset: { pendingExpiresAt: 1 } });
  },

  /** Clears a lock whose time has passed (P3: the counter resets when the lock expires). */
  async clearExpiredLock(id: mongoose.Types.ObjectId, now: Date): Promise<void> {
    await UserModel.updateOne(
      { _id: id, lockedUntil: trusted({ $ne: null, $lte: now }) },
      { $set: { failedLoginCount: 0, lockedUntil: null } },
    );
  },

  /**
   * Atomically reserves one login attempt on an unlocked account (P3). Returns the new count,
   * or null when the account is locked - so parallel guesses cannot exceed the limit unchecked.
   */
  async reserveLoginAttempt(id: mongoose.Types.ObjectId): Promise<number | null> {
    const doc = await UserModel.findOneAndUpdate(
      { _id: id, lockedUntil: null },
      { $inc: { failedLoginCount: 1 } },
      { returnDocument: 'after', projection: { failedLoginCount: 1 } },
    )
      .lean<{ failedLoginCount: number }>()
      .exec();
    return doc ? doc.failedLoginCount : null;
  },

  /** Sets the lock only if not already locked, so a lock is never extended. */
  async lock(id: mongoose.Types.ObjectId, until: Date): Promise<boolean> {
    const res = await UserModel.updateOne({ _id: id, lockedUntil: null }, { $set: { lockedUntil: until } });
    return res.modifiedCount === 1;
  },

  async loginSucceeded(id: mongoose.Types.ObjectId, rehash?: string): Promise<void> {
    await UserModel.updateOne(
      { _id: id },
      { $set: { failedLoginCount: 0, lockedUntil: null, ...(rehash ? { passwordHash: rehash } : {}) } },
    );
  },

  async setPassword(id: mongoose.Types.ObjectId, passwordHash: string, opts: { mustChangePassword: boolean }): Promise<void> {
    await UserModel.updateOne(
      { _id: id },
      { $set: { passwordHash, mustChangePassword: opts.mustChangePassword, failedLoginCount: 0, lockedUntil: null } },
    );
  },

  listOfficers(filter: { departmentId?: string; active?: boolean }): Promise<User[]> {
    const q: Record<string, unknown> = { role: 'OFFICER' };
    if (filter.departmentId) q.departmentId = new mongoose.Types.ObjectId(filter.departmentId);
    if (filter.active === true) q.disabledAt = null;
    if (filter.active === false) q.disabledAt = trusted({ $ne: null });
    return UserModel.find(q).sort({ name: 1 }).lean<User[]>().exec();
  },

  findOfficerById(id: string): Promise<User | null> {
    if (!mongoose.isValidObjectId(id)) return Promise.resolve(null);
    return UserModel.findOne({ _id: new mongoose.Types.ObjectId(id), role: 'OFFICER' }).lean<User>().exec();
  },

  async updateOfficer(
    id: mongoose.Types.ObjectId,
    set: { departmentId?: mongoose.Types.ObjectId; disabledAt?: Date | null },
    session: mongoose.ClientSession,
  ): Promise<User | null> {
    return UserModel.findOneAndUpdate({ _id: id, role: 'OFFICER' }, { $set: set }, { session, returnDocument: 'after' }).lean<User>().exec();
  },

  /** Local demo seed only (plan 04 J2): a verified account of any role, with an explicit must-change flag. */
  async createDemoUser(input: {
    role: Role;
    name: string;
    mobile: string;
    passwordHash: string;
    departmentId: mongoose.Types.ObjectId | null;
    consentVersion: string | null;
    now: Date;
  }): Promise<User> {
    const doc = await UserModel.create({
      role: input.role,
      name: input.name,
      mobile: input.mobile,
      passwordHash: input.passwordHash,
      departmentId: input.departmentId,
      mobileVerified: true,
      mustChangePassword: false,
      ...(input.consentVersion ? { consent: { version: input.consentVersion, acceptedAt: input.now } } : {}),
    });
    return doc.toObject() as User;
  },

  /** Local seed only (plan 02 G5); officer management screens come with the user-management slice. */
  async createOfficer(
    input: { name: string; mobile: string; passwordHash: string; departmentId: mongoose.Types.ObjectId; _id?: mongoose.Types.ObjectId },
    session?: mongoose.ClientSession,
  ): Promise<User> {
    const [doc] = await UserModel.create([{
      ...(input._id ? { _id: input._id } : {}),
      role: 'OFFICER',
      name: input.name,
      mobile: input.mobile,
      passwordHash: input.passwordHash,
      departmentId: input.departmentId,
      mobileVerified: true,
      mustChangePassword: true,
    }], { session });
    return doc!.toObject() as User;
  },

  async createAdmin(input: { name: string; mobile: string; passwordHash: string }): Promise<User> {
    const doc = await UserModel.create({
      role: 'ADMIN',
      name: input.name,
      mobile: input.mobile,
      passwordHash: input.passwordHash,
      mobileVerified: true,
      mustChangePassword: true,
    });
    return doc.toObject() as User;
  },
};
