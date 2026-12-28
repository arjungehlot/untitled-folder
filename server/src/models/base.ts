import mongoose, { Schema, type Model, type SchemaDefinition } from 'mongoose';
import { actor } from '../utils/context.js';

export const ref = (model: string, required = false) => ({ type: Schema.Types.ObjectId, ref: model, ...(required ? { required: true } : {}) });
export const num = (def = 0) => ({ type: Number, default: def });
export const reqStr = { type: String, required: true, trim: true };
export const str = { type: String, trim: true };
export const reqDate = { type: Date, required: true };
export const status = (values: string[], def = values[0]) => ({ type: String, enum: values, default: def, index: true });

export function define(name: string, def: SchemaDefinition, indexes: [Record<string, 1 | -1>, any?][] = []): Model<any> {
  const s = new Schema(
    { ...def, createdBy: ref('User'), updatedBy: ref('User'), createdByName: String },
    { timestamps: true, optimisticConcurrency: true },
  );
  s.pre('save', function () {
    const a = actor();
    if (!a.id) return;
    if (this.isNew) { this.set('createdBy', a.id); this.set('createdByName', a.name); }
    this.set('updatedBy', a.id);
  });
  for (const [f, o] of indexes) s.index(f, o);
  return (mongoose.models[name] as Model<any>) ?? mongoose.model<any>(name, s);
}
export const sub = (def: SchemaDefinition, withId = true) => new Schema(def, { _id: withId });
