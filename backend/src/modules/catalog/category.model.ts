import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const localized = new Schema({ en: { type: String, required: true }, hi: { type: String, required: true } }, { _id: false });

/**
 * Category -> department routing map (DESIGN.md section 6). `departmentId: null` (e.g. OTHER) or an inactive
 * department sends the complaint to the admin's Unrouted queue.
 */
const categorySchema = new Schema(
  {
    code: { type: String, required: true, unique: true },
    name: { type: localized, required: true },
    departmentId: { type: Schema.Types.ObjectId, default: null },
    active: { type: Boolean, required: true, default: true },
  },
  { timestamps: true, strict: 'throw' },
);

export type CategoryDoc = InferSchemaType<typeof categorySchema> & { _id: mongoose.Types.ObjectId };

export const CategoryModel = mongoose.model('Category', categorySchema, 'categories');
