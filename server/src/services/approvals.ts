import { Approval } from '../models/index.js';
import { actor, can } from '../utils/context.js';
import { conflict, forbidden, notFound } from '../utils/errors.js';
import { money } from '../utils/num.js';
import { audit, notify } from './core.js';

interface Handler { permission: string; link: string; approve: (id: any) => Promise<unknown>; reject: (id: any) => Promise<unknown> }
const handlers = new Map<string, Handler>();
export const registerApproval = (docType: string, h: Handler) => { handlers.set(docType, h); };
export const approvalTypes = () => [...handlers].map(([docType, h]) => ({ docType, permission: h.permission }));

export async function requestApproval(p: { docType: string; doc: any; amount?: number; title: string; reason?: string }) {
  const h = handlers.get(p.docType)!;
  const a = actor();
  const [x] = await Approval.create([{
    docType: p.docType, docId: p.doc._id, refNo: p.doc.no, title: p.title, amount: p.amount ?? 0, reason: p.reason, permission: h.permission,
    requestedBy: a.id || undefined, requestedByName: a.name, link: `${h.link}/${p.doc._id}`,
  }]);
  await notify({ title: `Approval needed: ${p.doc.no}`, message: `${p.title}${p.amount ? ` · NPR ${money(p.amount)}` : ''}`, severity: 'warning', permission: h.permission, link: '/approvals' });
  await audit('submit', p.docType, p.doc, { summary: 'Submitted for approval' });
  return x;
}

export async function decide(id: string, decision: 'approved' | 'rejected', remarks?: string) {
  const a = actor();
  const x = await Approval.findById(id);
  if (!x) throw notFound('Approval request not found');
  if (!can(x.permission)) throw forbidden();
  if (x.status !== 'pending') throw conflict(`${x.refNo} is already ${x.status}`);
  if (String(x.requestedBy) === a.id && a.roleKey !== 'owner') throw forbidden('You cannot decide on your own request');
  x.status = decision; x.decidedBy = a.id; x.decidedByName = a.name; x.decidedAt = new Date(); x.remarks = remarks;
  await x.save();
  const h = handlers.get(x.docType)!;
  await (decision === 'approved' ? h.approve(x.docId) : h.reject(x.docId));
  await notify({ title: `${x.refNo} ${decision}`, message: `${x.title}${remarks ? `: ${remarks}` : ''}`, severity: decision === 'approved' ? 'success' : 'critical', user: x.requestedBy, link: x.link });
  await audit(decision === 'approved' ? 'approve' : 'reject', x.docType, { _id: x.docId, no: x.refNo }, { summary: remarks });
  return x;
}
export const cancelApproval = (docId: any) => Approval.updateMany({ docId, status: 'pending' }, { status: 'cancelled' });
