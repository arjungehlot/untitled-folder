import { AuditLog, Counter, Notification } from '../models/index.js';
import { actor } from '../utils/context.js';
import { fiscalYear } from '../utils/date.js';

/** Gapless numbering: runs inside the caller's transaction, so a rollback returns the number. */
export async function nextNo(prefix: string, date?: Date, width = 4) {
  const key = date ? `${prefix}-${fiscalYear(date).code}` : prefix;
  const c = await Counter.findOneAndUpdate({ key }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' });
  return `${key}-${String(c.seq).padStart(width, '0')}`;
}

const HIDDEN = new Set(['passwordHash', '__v', 'updatedAt', 'createdAt', 'createdBy', 'updatedBy', 'createdByName', '_id', 'tokenVersion']);
const plain = (d: any) => (d ? JSON.parse(JSON.stringify(d.toObject ? d.toObject({ depopulate: true }) : d)) : undefined);

export async function audit(action: string, entity: string, doc: any, opts: { summary?: string; before?: any } = {}) {
  const a = actor();
  let before = plain(opts.before);
  let after = plain(doc);
  if (before && after) {
    const b: any = {}; const c: any = {};
    for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (!HIDDEN.has(k) && JSON.stringify(before[k]) !== JSON.stringify(after[k])) { b[k] = before[k]; c[k] = after[k]; }
    }
    before = b; after = c;
  } else if (after) for (const k of HIDDEN) delete after[k];
  await AuditLog.create({
    user: a.id || undefined, userName: a.name, role: a.roleKey, ip: a.ip, action, entity, entityId: doc?._id ? String(doc._id) : undefined,
    refNo: doc?.no ?? doc?.batchNo ?? doc?.code ?? doc?.name, summary: opts.summary, before, after: action === 'delete' ? undefined : after,
    ...(action === 'delete' ? { before: after } : {}),
  });
}

/** Notifies one user, or everyone who holds a permission. A dedupeKey suppresses repeats for a day. */
export async function notify(n: { title: string; message?: string; severity?: string; link?: string; permission?: string; user?: any; dedupeKey?: string }) {
  if (n.dedupeKey && (await Notification.exists({ dedupeKey: n.dedupeKey, createdAt: { $gt: new Date(Date.now() - 86400000) } }))) return;
  await Notification.create(n);
}
