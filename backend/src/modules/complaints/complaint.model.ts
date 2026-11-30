import mongoose, { Schema, type InferSchemaType } from 'mongoose';
import { COMPLAINT_STATUSES } from '@grievance/shared';

/**
 * `complaints` - current state only, kept for fast queries (DESIGN.md section 3). History is in `complaint_events`.
 * Every state change is a conditional update on `version` inside the event's transaction (optimistic concurrency).
 * Timestamps come from the injected clock, not Mongoose, so lifecycle tests stay deterministic.
 */
const complaintSchema = new Schema(
  {
    referenceId: { type: String, required: true, unique: true, immutable: true },
    citizenId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    departmentId: { type: Schema.Types.ObjectId, default: null },
    categoryCode: { type: String, required: true },
    title: { type: String, required: true },
    description: { type: String, required: true },
    location: { type: String, required: true },
    status: { type: String, enum: COMPLAINT_STATUSES, required: true },
    assignedOfficerId: { type: Schema.Types.ObjectId, default: null },
    pushbackCount: { type: Number, required: true, default: 0, min: 0 },
    reassignmentCount: { type: Number, required: true, default: 0, min: 0 },
    resolvedAt: { type: Date, default: null },
    autoCloseAt: { type: Date, default: null },
    /** Start of the display-only overdue window: entry into ASSIGNED, reset on REOPENED (ADR-0005). */
    overdueClockAt: { type: Date, default: null },
    attachmentIds: { type: [Schema.Types.ObjectId], default: [] },
    version: { type: Number, required: true, default: 0 },
    createdAt: { type: Date, required: true, immutable: true },
    updatedAt: { type: Date, required: true },
  },
  { strict: 'throw', versionKey: false },
);

complaintSchema.index({ citizenId: 1, createdAt: -1, _id: -1 });
complaintSchema.index({ departmentId: 1, status: 1, createdAt: -1 });
complaintSchema.index({ departmentId: 1, status: 1, overdueClockAt: 1 });
complaintSchema.index({ status: 1, autoCloseAt: 1 });
complaintSchema.index({ createdAt: -1, _id: -1 });

export type ComplaintDoc = InferSchemaType<typeof complaintSchema> & { _id: mongoose.Types.ObjectId };

export const ComplaintModel = mongoose.model('Complaint', complaintSchema, 'complaints');
