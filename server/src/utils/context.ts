import { AsyncLocalStorage } from 'node:async_hooks';
import mongoose from 'mongoose';

export interface Actor { id: string; name: string; roleKey: string; permissions: string[]; ip?: string }
const als = new AsyncLocalStorage<Actor>();
export const runAs = <T>(a: Actor, fn: () => T) => als.run(a, fn);
export const actor = (): Actor => als.getStore() ?? { id: '', name: 'System', roleKey: 'system', permissions: [] };
export const can = (perm: string, a = actor()) => a.permissions.includes('*') || a.permissions.includes(perm);

/** Runs fn in one MongoDB transaction; retried by the driver on write conflicts. */
export async function txn<T>(fn: () => Promise<T>): Promise<T> {
  let out!: T;
  await mongoose.connection.transaction(async () => { out = await fn(); });
  return out;
}
