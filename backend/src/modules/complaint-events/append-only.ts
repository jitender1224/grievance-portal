import type { Schema } from 'mongoose';

const QUERY_OPS = [
  'updateOne',
  'updateMany',
  'findOneAndUpdate',
  'replaceOne',
  'findOneAndReplace',
  'deleteOne',
  'deleteMany',
  'findOneAndDelete',
] as const;

/**
 * Layer 2 of the append-only design (DESIGN.md section 3, C4): every update/delete path throws before it reaches
 * the database - query helpers, document methods, bulkWrite, and save() on an existing document.
 */
export function makeAppendOnly(schema: Schema, label: string): void {
  const refuse = (op: string) => {
    throw new Error(`${label} is append-only: ${op} is not allowed`);
  };
  for (const op of QUERY_OPS) {
    schema.pre(op, { document: false, query: true }, () => refuse(op));
  }
  schema.pre(['updateOne', 'deleteOne'], { document: true, query: false }, () => refuse('document update/delete'));
  // Validation runs before save hooks, so guard both: an existing document can never be written back.
  schema.pre(['validate', 'save'], function () {
    if (!this.isNew) refuse('save of an existing document');
  });
  schema.pre('bulkWrite', () => refuse('bulkWrite'));
}
