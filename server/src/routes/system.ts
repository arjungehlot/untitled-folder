import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { ALL_PERMISSIONS, MODULES } from '../config/permissions.js';
import { allow } from '../middleware/auth.js';
import * as M from '../models/index.js';
import { ACC } from '../services/accounting.js';
import { decide } from '../services/approvals.js';
import { audit } from '../services/core.js';
import { dashboard } from '../services/dashboard.js';
import { DOCUMENTS, renderPdf } from '../services/documents.js';
import { previewBatch, traceBatch } from '../services/production.js';
import { REPORTS, runReport } from '../services/reports.js';
import { getSettings } from '../services/settings.js';
import { priceLines } from '../services/trade.js';
import { taxGateway } from '../services/taxGateway.js';
import { actor, can, txn } from '../utils/context.js';
import { fiscalYear, iso, toBS, today } from '../utils/date.js';
import { bad, conflict, forbidden, notFound } from '../utils/errors.js';
import { sendTable } from '../utils/export.js';
import { day, id, V } from '../validators/index.js';

export const systemRouter = Router();
const x = systemRouter;

x.get('/dashboard', allow('dashboard:view'), async (_q, res) => { res.json(await dashboard()); });
x.get('/calendar', (_q, res) => { const t = today(); const f = fiscalYear(t); res.json({ ad: iso(t), bs: toBS(t), fiscalYear: f.label, fyStart: iso(f.start), fyEnd: iso(f.end) }); });

// ---- Reports
const params = z.object({ from: day.optional(), to: day.optional(), account: id.optional(), party: id.optional(), format: z.enum(['csv', 'xlsx']).optional() });
x.get('/reports', allow('reports:view'), (_q, res) => { res.json(Object.entries(REPORTS).filter(([, r]) => can(r.perm)).map(([key, r]) => ({ key, title: r.title, group: r.group, needs: r.needs }))); });
x.get('/reports/:key', allow('reports:view'), async (req, res) => {
  const key = String(req.params.key); const def = Object.hasOwn(REPORTS, key) ? REPORTS[key] : undefined; if (!def) throw notFound('Report not found'); if (!can(def.perm)) throw forbidden();
  const q = params.parse(Object.fromEntries(Object.entries(req.query).filter(([, v]) => v))); const to = q.to ?? today(); const from = q.from ?? fiscalYear(to).start;
  if (from > to) throw bad('The start date is after the end date');
  const r = await runReport(key, { from, to, account: q.account, party: q.party });
  if (!q.format) return void res.json(r);
  if (!can('reports:export')) throw forbidden(); await sendTable(res, q.format, key, r.columns, r.rows);
});
x.get('/documents/:type/:id', async (req, res) => {
  const d = Object.hasOwn(DOCUMENTS, req.params.type) ? DOCUMENTS[req.params.type] : undefined; if (!d) throw notFound('Document not found'); if (!can(d.perm)) throw forbidden();
  const { buffer, filename } = await renderPdf(req.params.type, id.parse(req.params.id)); res.type('application/pdf').set('Content-Disposition', `inline; filename="${filename}"`).send(buffer);
});

// ---- Production helpers
x.post('/production-batches/:id/preview', allow('costing:view'), async (req, res) => { res.json(await previewBatch(req.params.id as string, V.complete.parse(req.body))); });
x.get('/production-batches/:id/trace', allow('production:view'), async (req, res) => { res.json(await traceBatch(req.params.id as string)); });
x.post('/attendance/bulk', allow('hr:create'), async (req, res) => {
  const b = V.attendanceBulk.parse(req.body); await txn(async () => { for (const r of b.rows) await M.Attendance.updateOne({ employee: r.employee, date: b.date }, { $set: { status: r.status } }, { upsert: true }); await audit('mark', 'Attendance', undefined, { summary: `${b.rows.length} employees for ${iso(b.date)}` }); }); res.json({ ok: true });
});

/** Live totals for a form. The same function prices the saved document, so what the user sees is what is stored. */
x.post('/price-lines', allow('purchases:create', 'sales:create', 'purchases:edit', 'sales:edit'), async (req, res) => {
  const b = z.object({ side: z.enum(['purchase', 'sale']), lines: V.quotation.shape.lines }).parse(req.body); res.json(await priceLines(b.lines, { side: b.side }));
});

// ---- Lookups for form pickers: minimal fields, no prices paid or salaries
type L = { M: any; perms: string[]; filter?: any; map: (d: any) => any; pop?: [string, string][]; search: string[]; sort?: any };
const base = (d: any) => ({ value: d._id, label: `${d.code} · ${d.name}` });
const LOOKUPS: Record<string, L> = {
  suppliers: { M: M.Supplier, perms: ['suppliers:view'], filter: { isActive: true }, search: ['code', 'name'], map: base },
  customers: { M: M.Customer, perms: ['customers:view'], filter: { isActive: true }, search: ['code', 'name'], map: base },
  items: { M: M.Item, perms: ['inventory:view', 'sales:view', 'purchases:view'], filter: { isActive: true }, search: ['code', 'name'], sort: { category: 1, code: 1 }, map: (d) => ({ ...base(d), uom: d.uom, category: d.category, taxable: d.taxable, sellingPrice: d.sellingPrice, ...(can('grn:view') ? { purchaseRate: d.purchaseRate } : {}) }) },
  warehouses: { M: M.Warehouse, perms: ['inventory:view', 'sales:view', 'purchases:view'], filter: { isActive: true }, search: ['code', 'name'], map: base },
  machines: { M: M.Machine, perms: ['machines:view'], filter: { status: { $ne: 'retired' } }, search: ['code', 'name'], map: (d) => ({ ...base(d), status: d.status, capacity: d.capacityKgPerHour }) },
  employees: { M: M.Employee, perms: ['hr:view', 'production:view'], filter: { status: { $ne: 'left' } }, search: ['code', 'name'], map: base },
  campaigns: { M: M.Campaign, perms: ['marketing:view'], search: ['no', 'name'], sort: { startDate: -1 }, map: (d) => ({ value: d._id, label: d.name }) },
  'money-accounts': { M: M.Account, perms: ['payments:view', 'expenses:view', 'finance:view'], filter: { isActive: true, $or: [{ isCash: true }, { isBank: true }] }, search: ['code', 'name'], map: base },
  'expense-accounts': { M: M.Account, perms: ['expenses:view', 'finance:view'], filter: { isActive: true, type: 'expense', isSystem: { $ne: true } }, search: ['code', 'name'], map: base },
  accounts: { M: M.Account, perms: ['finance:view'], filter: { isActive: true }, search: ['code', 'name'], map: base },
  'open-pos': { M: M.PurchaseOrder, perms: ['grn:view'], filter: { status: { $in: ['approved', 'partially_received'] } }, search: ['no'], sort: { date: -1 }, pop: [['supplier', 'name']], map: (d) => ({ value: d._id, label: `${d.no} · ${d.supplier?.name}` }) },
  'uninvoiced-grns': { M: M.Grn, perms: ['purchases:view'], filter: { status: 'approved', invoiced: { $ne: true } }, search: ['no'], sort: { date: -1 }, pop: [['supplier', 'name']], map: (d) => ({ value: d._id, label: `${d.no} · ${d.supplier?.name}` }) },
  'approved-grns': { M: M.Grn, perms: ['purchases:view', 'quality:view'], filter: { status: 'approved' }, search: ['no'], sort: { date: -1 }, pop: [['supplier', 'name']], map: (d) => ({ value: d._id, label: `${d.no} · ${d.supplier?.name}` }) },
  'open-sos': { M: M.SalesOrder, perms: ['sales:view'], filter: { status: { $in: ['confirmed', 'partially_dispatched'] } }, search: ['no'], sort: { date: -1 }, pop: [['customer', 'name']], map: (d) => ({ value: d._id, label: `${d.no} · ${d.customer?.name}` }) },
  'invoiceable-sos': { M: M.SalesOrder, perms: ['sales:view'], filter: { status: { $in: ['confirmed', 'partially_dispatched', 'dispatched'] }, $expr: { $gt: [{ $sum: '$lines.qty' }, { $add: [{ $sum: '$lines.invoicedQty' }, 0.001] }] } }, search: ['no'], sort: { date: -1 }, pop: [['customer', 'name']], map: (d) => ({ value: d._id, label: `${d.no} · ${d.customer?.name}` }) },
  'qc-batches': { M: M.ProductionBatch, perms: ['quality:view'], filter: { status: 'completed' }, search: ['batchNo'], sort: { date: -1 }, map: (d) => ({ value: d._id, label: `${d.batchNo} · ${d.oilOutputKg} kg · QC ${d.qcStatus.replace('_', ' ')}` }) },
  'packable-batches': { M: M.ProductionBatch, perms: ['packaging:view'], filter: { status: 'completed', qcStatus: { $in: ['passed', 'not_due'] } }, search: ['batchNo'], sort: { date: -1 }, map: (d) => ({ value: d._id, label: d.batchNo }) },
  'packaging-runs': { M: M.PackagingRun, perms: ['quality:view'], filter: { status: 'completed' }, search: ['no'], sort: { date: -1 }, pop: [['packSize', 'name']], map: (d) => ({ value: d._id, label: `${d.no} · ${d.goodUnits} x ${d.packSize?.name}` }) },
  'pack-sizes': { M: M.PackSize, perms: ['packaging:view'], filter: { isActive: true }, search: ['name'], sort: { volumeMl: 1 }, map: (d) => ({ value: d._id, label: d.name }) },
};
x.get('/lookups/:type', async (req, res) => {
  const l = Object.hasOwn(LOOKUPS, req.params.type) ? LOOKUPS[req.params.type] : undefined; if (!l) throw notFound(); if (!l.perms.some((p) => can(p))) throw forbidden();
  const q = String(req.query.q ?? '').trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); const f: any[] = [l.filter ?? {}];
  if (q) f.push({ $or: l.search.map((s) => ({ [s]: new RegExp(q, 'i') })) }); if (typeof req.query.category === 'string' && req.params.type === 'items') f.push({ category: { $in: req.query.category.split(',') } });
  let c = l.M.find({ $and: f }).sort(l.sort ?? { code: 1 }).limit(200); for (const p of l.pop ?? []) c = c.populate(...p); let rows = (await c.lean()).map(l.map);
  if (req.params.type === 'packable-batches') { const ls = await M.StockLayer.find({ sourceId: { $in: rows.map((r: any) => r.value) }, sourceType: 'ProductionBatch', qtyRemaining: { $gt: 0 } }).populate('item', 'category').lean() as any[]; rows = rows.flatMap((r: any) => { const s = ls.find((y) => String(y.sourceId) === String(r.value) && y.item.category === 'bulk_oil'); return s ? [{ ...r, label: `${r.label} · ${s.qtyRemaining} kg left` }] : []; }); }
  if (req.params.type === 'items' && req.query.stock) { const lv = await M.StockLevel.find({ item: { $in: rows.map((r: any) => r.value) } }).lean() as any[]; for (const r of rows) r.available = Math.round(lv.filter((y) => String(y.item) === String(r.value)).reduce((s, y) => s + y.onHand - y.reserved - y.held, 0) * 1000) / 1000; }
  res.json(rows);
});
/** Codes already in use, so the form can suggest the next free one. */
const CODED: Record<string, [any, string]> = { items: [M.Item, 'inventory'], warehouses: [M.Warehouse, 'inventory'], suppliers: [M.Supplier, 'suppliers'], customers: [M.Customer, 'customers'], employees: [M.Employee, 'hr'], machines: [M.Machine, 'machines'], accounts: [M.Account, 'finance'] };
x.get('/:kind/codes', async (req, res, next) => { const c = Object.hasOwn(CODED, req.params.kind) ? CODED[req.params.kind] : undefined; if (!c) return next(); if (!can(`${c[1]}:create`)) throw forbidden(); res.json(await c[0].distinct('code')); });
/** Open quantities for a source document, used to prefill the next step. */
x.get('/prefill/:type/:id', async (req, res) => {
  const { type } = req.params; const key = id.parse(req.params.id); const need = (p: string) => { if (!can(p)) throw forbidden(); }; const q3 = (n: number) => Math.round(n * 1000) / 1000;
  const L = (l: any, extra: any) => ({ item: l.item._id, itemName: l.item.name, uom: l.item.uom, ...extra });
  if (type === 'grn') { need('grn:view'); const d = await M.PurchaseOrder.findById(key).populate('lines.item', 'name uom').lean() as any; if (!d) throw notFound(); return void res.json({ lines: d.lines.map((l: any) => L(l, { poLine: l._id, ordered: l.qty, open: q3(Math.max(0, l.qty - l.receivedQty)), receivedQty: q3(Math.max(0, l.qty - l.receivedQty)), rejectedQty: 0 })) }); }
  if (type === 'purchase-invoice') { need('purchases:view'); const d = await M.Grn.findById(key).populate('lines.item', 'name uom').lean() as any; if (!d) throw notFound(); return void res.json({ lines: d.lines.filter((l: any) => l.acceptedQty > l.returnedQty).map((l: any) => L(l, { grnLine: l._id, qty: q3(l.acceptedQty - l.returnedQty), rate: l.rate, taxable: !!l.taxable })) }); }
  if (type === 'purchase-return') { need('purchases:view'); const d = await M.Grn.findById(key).populate('lines.item', 'name uom').lean() as any; if (!d) throw notFound(); return void res.json({ lines: d.lines.map((l: any) => L(l, { grnLine: l._id, open: q3(l.acceptedQty - l.returnedQty), qty: 0 })) }); }
  if (type === 'dispatch' || type === 'sales-invoice') { need('sales:view'); const d = await M.SalesOrder.findById(key).populate('lines.item', 'name uom').lean() as any; if (!d) throw notFound(); const { sales } = await getSettings(); return void res.json({ lines: d.lines.map((l: any) => { const open = q3(type === 'dispatch' ? l.qty - l.dispatchedQty : (sales.invoicePolicy === 'dispatched' ? l.dispatchedQty : l.qty) - l.invoicedQty); return L(l, { soLine: l._id, ordered: l.qty, open, qty: open }); }).filter((l: any) => l.open > 0) }); }
  if (type === 'open-invoices') { const supplier = req.query.kind === 'supplier_payment'; need('payments:view'); const IM: any = supplier ? M.PurchaseInvoice : M.SalesInvoice; const rows = await IM.find({ [supplier ? 'supplier' : 'customer']: key, status: { $in: ['posted', 'partially_paid'] } }).sort({ dueDate: 1 }).lean(); return void res.json({ lines: rows.map((r: any) => ({ invoice: r._id, invoiceNo: r.no, date: r.date, dueDate: r.dueDate, total: r.total, balance: r.balance, amount: 0 })) }); }
  throw notFound();
});

// ---- Search
x.get('/search', async (req, res) => {
  const q = String(req.query.q ?? '').trim().slice(0, 60); if (q.length < 2) return void res.json([]); const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'); const out: any[] = [];
  const S: [string, string, any, string[], string][] = [
    ['suppliers:view', 'Supplier', M.Supplier, ['name', 'code', 'phone'], '/purchase/suppliers'], ['customers:view', 'Customer', M.Customer, ['name', 'code', 'phone'], '/sales/customers'], ['inventory:view', 'Item', M.Item, ['name', 'code'], '/inventory/items'],
    ['purchases:view', 'Purchase order', M.PurchaseOrder, ['no'], '/purchase/orders'], ['grn:view', 'Goods receipt', M.Grn, ['no', 'lines.batchNo'], '/purchase/grns'], ['purchases:view', 'Purchase invoice', M.PurchaseInvoice, ['no', 'supplierInvoiceNo'], '/purchase/invoices'],
    ['production:view', 'Production batch', M.ProductionBatch, ['batchNo'], '/production/batches'], ['sales:view', 'Sales order', M.SalesOrder, ['no'], '/sales/orders'], ['invoices:view', 'Sales invoice', M.SalesInvoice, ['no', 'buyerName'], '/sales/invoices'], ['dispatch:view', 'Dispatch', M.Dispatch, ['no', 'vehicleNo'], '/sales/dispatches'],
    ['payments:view', 'Payment', M.Payment, ['no', 'reference'], '/finance/payments'], ['hr:view', 'Employee', M.Employee, ['name', 'code'], '/hr/employees'],
  ];
  for (const [perm, type, Mo, f, link] of S) { if (!can(perm) || out.length >= 24) continue; for (const d of await Mo.find({ $or: f.map((k) => ({ [k]: rx })) }).limit(4).lean()) out.push({ type, title: d.name ?? d.no ?? d.batchNo, sub: d.name ? d.code : d.buyerName, link: `${link}/${d._id}` }); }
  res.json(out);
});

// ---- Approvals and notifications
x.get('/approvals', async (req, res) => {
  const a = actor(); const st = String(req.query.status || 'pending'); const own = req.query.mine === 'true'; const f: any = st === 'all' ? {} : { status: st };
  if (own) f.requestedBy = a.id; else if (!a.permissions.includes('*')) f.permission = { $in: a.permissions };
  const limit = 20; const page = Math.max(1, Number(req.query.page) || 1); const rows = await M.Approval.find(f).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean() as any[];
  res.json({ rows: rows.map((r) => ({ ...r, canDecide: r.status === 'pending' && can(r.permission) && (String(r.requestedBy) !== a.id || a.roleKey === 'owner') })), total: await M.Approval.countDocuments(f), page, limit });
});
x.post('/approvals/:id/:decision', async (req, res) => {
  const d = z.enum(['approve', 'reject']).parse(req.params.decision); const b = z.object({ remarks: z.string().trim().max(500).optional() }).parse(req.body ?? {}); if (d === 'reject' && !b.remarks) throw bad('Give a reason for rejecting');
  await txn(() => decide(req.params.id as string, d === 'approve' ? 'approved' : 'rejected', b.remarks)); res.json({ ok: true });
});
const mine = () => { const a = actor(); return { $or: [{ user: a.id }, { user: null, ...(a.permissions.includes('*') ? {} : { permission: { $in: a.permissions } }) }] }; };
x.get('/notifications', async (req, res) => {
  const a = actor(); const limit = Math.min(50, Number(req.query.limit) || 20); const page = Math.max(1, Number(req.query.page) || 1); const f: any = req.query.unread === 'true' ? { $and: [mine(), { readBy: { $ne: a.id } }] } : mine();
  const rows = await M.Notification.find(f).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean() as any[];
  res.json({ rows: rows.map(({ readBy, ...n }) => ({ ...n, read: readBy.some((u: any) => String(u) === a.id) })), total: await M.Notification.countDocuments(f), unread: await M.Notification.countDocuments({ $and: [mine(), { readBy: { $ne: a.id } }] }), page, limit });
});
x.post('/notifications/read', async (req, res) => { const b = z.object({ ids: z.array(id).max(100).optional() }).parse(req.body ?? {}); await M.Notification.updateMany({ $and: [mine(), b.ids ? { _id: { $in: b.ids } } : {}] }, { $addToSet: { readBy: actor().id } }); res.json({ ok: true }); });

// ---- Settings, users and roles
x.get('/settings', async (_q, res) => { const s = await getSettings(); if (can('settings:view')) return void res.json({ ...s, taxIntegration: taxGateway.status() }); res.json({ company: s.company, tax: { vatRate: s.tax.vatRate }, stock: { deductionPolicy: s.stock.deductionPolicy }, sales: s.sales, quality: s.quality, ...(can('costing:view') ? { costing: s.costing } : {}) }); });
x.put('/settings/:key', allow('settings:edit', 'costing:edit'), async (req, res) => {
  const key = req.params.key as string; const v = Object.hasOwn(V.settings, key) ? V.settings[key] : undefined; if (!v) throw notFound(); if (key !== 'costing' && !can('settings:edit')) throw forbidden();
  const value = v.parse(req.body); await txn(async () => { const before = (await getSettings() as any)[key]; await M.Setting.updateOne({ key }, { $set: { value } }, { upsert: true }); await audit('update', 'Setting', { name: key, value }, { before: { value: before } }); }); res.json(await getSettings());
});
x.get('/permissions', allow('users:view'), (_q, res) => { res.json(MODULES); });
x.get('/roles', allow('users:view'), async (_q, res) => { res.json(await M.Role.find().sort({ createdAt: 1 }).lean()); });
x.put('/roles/:id', allow('users:edit'), async (req, res) => {
  const b = z.object({ permissions: z.array(z.string().refine((p) => ALL_PERMISSIONS.includes(p), 'Unknown permission')) }).parse(req.body);
  const r = await txn(async () => { const d = await M.Role.findById(req.params.id); if (!d) throw notFound(); if (d.key === 'owner') throw conflict('The owner role always has full access'); if (!can('*') && b.permissions.some((p) => !can(p) && !d.permissions.includes(p))) throw forbidden('You cannot grant a permission you do not have'); const before = d.toObject(); d.permissions = [...new Set(b.permissions)]; await d.save(); await audit('update', 'Role', d, { before }); return d; }); res.json(r);
});
x.get('/users', allow('users:view'), async (_q, res) => { res.json(await M.User.find().populate('role', 'name key').sort({ createdAt: 1 }).select('-tokenVersion').lean()); });
async function saveUser(b: any, uid?: string) {
  return txn(async () => {
    const role = await M.Role.findById(b.role); if (!role) throw bad('Choose a role'); const d = uid ? await M.User.findById(uid).populate('role') : new M.User(); if (!d) throw notFound();
    const owner = actor().roleKey === 'owner'; if (!owner && (role.key === 'owner' || d.role?.key === 'owner')) throw forbidden('Only the owner can manage owner accounts');
    if (uid === actor().id && (!b.isActive || String(role._id) !== String(d.role._id))) throw conflict('You cannot disable yourself or change your own role');
    const before = uid ? d.toObject() : undefined; const revoke = uid && (b.password || (!b.isActive && d.isActive)); const { password, ...rest } = b; d.set({ ...rest, role: role._id });
    if (password) { d.passwordHash = await bcrypt.hash(password, 12); d.mustChangePassword = true; } if (!uid && !password) throw bad('Set a temporary password');
    if (revoke) { d.tokenVersion += 1; await M.RefreshToken.deleteMany({ user: d._id }); } await d.save();
    const safe = d.toObject(); delete safe.passwordHash; if (before) delete before.passwordHash; await audit(uid ? 'update' : 'create', 'User', safe, { before, summary: password ? 'Temporary password set' : undefined }); return { _id: d._id };
  });
}
x.post('/users', allow('users:create'), async (req, res) => { res.status(201).json(await saveUser(V.user.parse(req.body))); });
x.put('/users/:id', allow('users:edit'), async (req, res) => { res.json(await saveUser(V.user.parse(req.body), req.params.id as string)); });
x.get('/account-codes', allow('finance:view'), (_q, res) => { res.json(ACC); });
