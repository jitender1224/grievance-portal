import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const localized = new Schema({ en: { type: String, required: true }, hi: { type: String, required: true } }, { _id: false });

/** Departments (DESIGN.md section 3). Seeded by `seed:catalog`; no editing screen in the first release. */
const departmentSchema = new Schema(
  {
    code: { type: String, required: true, unique: true },
    name: { type: localized, required: true },
    active: { type: Boolean, required: true, default: true },
  },
  { timestamps: true, strict: 'throw' },
);

export type DepartmentDoc = InferSchemaType<typeof departmentSchema> & { _id: mongoose.Types.ObjectId };

export const DepartmentModel = mongoose.model('Department', departmentSchema, 'departments');
