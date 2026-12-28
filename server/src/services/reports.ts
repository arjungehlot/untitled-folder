import mongoose from 'mongoose';
import { Account, Campaign, Customer, Dispatch, Item, JournalEntry, Machine, ProductionBatch, PurchaseInvoice, SalesInvoice, StockLayer, StockLevel, StockMovement, Supplier } from '../models/index.js';
import { addDays, fiscalYear, iso, toBS, today } from '../utils/date.js';
import { bad } from '../utils/errors.js';
import { r2, r3, r4, sum } from '../utils/num.js';
import { ACC, inventoryAcc } from './accounting.js';

type Col = { key: string; label: string; type?: 'text' | 'money' | 'qty' | 'pct' | 'date' | 'status' };
export interface Report { title: string; period?: string; columns: Col[]; rows: any[]; note?: string }
export interface Params { from: Date; to: Date; account?: string; party?: string; warehouse?: string }
const col = (key: string, label: string, type: Col['type'] = 'text'): Col => ({ key, label, type });
const total = (label: any, r: any) => ({ ...label, ...r, _style: 'total' });
const group = (o: any) => ({ ...o, _style: 'group' });
const range = (p: Params) => ({ $gte: p.from, $lt: addDays(p.to, 1) });
const oid = (s: string) => new mongoose.Types.ObjectId(s);

async function balances(match: any) {
  const rows = await JournalEntry.aggregate([{ $match: match }, { $unwind: '$lines' }, { $group: { _id: '$lines.account', dr: { $sum: '$lines.debit' }, cr: { $sum: '$lines.credit' } } }]);
  return new Map(rows.map((r: any) => [String(r._id), { dr: r2(r.dr), cr: r2(r.cr), net: r2(r.dr - r.cr) }]));
}
const accounts = () => Account.find().sort({ code: 1 }).lean() as Promise<any[]>;

async function trialBalance(p: Params): Promise<Report> {
  const [open, mov, accs] = [await balances({ date: { $lt: p.from } }), await balances({ date: range(p) }), await accounts()];
  const rows = accs.map((a) => {
    const o = open.get(String(a._id))?.net ?? 0; const m = mov.get(String(a._id)); const c = r2(o + (m?.net ?? 0));
    return { code: a.code, name: a.name, opening: o, debit: m?.dr ?? 0, credit: m?.cr ?? 0, closingDr: c > 0 ? c : 0, closingCr: c < 0 ? -c : 0 };
  }).filter((r) => r.opening || r.debit || r.credit);
  const t = (k: string) => r2(sum(rows, (r: any) => r[k]));
  return { title: 'Trial Balance', columns: [col('code', 'Code'), col('name', 'Account'), col('opening', 'Opening (Dr +)', 'money'), col('debit', 'Debit', 'money'), col('credit', 'Credit', 'money'), col('closingDr', 'Closing Dr', 'money'), col('closingCr', 'Closing Cr', 'money')],
    rows: [...rows, total({ name: 'Total' }, { opening: t('opening'), debit: t('debit'), credit: t('credit'), closingDr: t('closingDr'), closingCr: t('closingCr') })] };
}

export async function pnl(from: Date, to: Date) {
  const b = await balances({ date: { $gte: from, $lt: addDays(to, 1) } }); const accs = await accounts();
  const pick = (f: (a: any) => boolean, s: number) => accs.filter(f).map((a) => ({ code: a.code, name: a.name, amount: r2(s * (b.get(String(a._id))?.net ?? 0)) })).filter((x) => x.amount);
  const income = pick((a) => a.type === 'income' && a.code < '4100', -1); const other = pick((a) => a.type === 'income' && a.code >= '4100', -1);
  const cogs = pick((a) => a.type === 'expense' && a.code < '6000', 1); const opex = pick((a) => a.type === 'expense' && a.code >= '6000', 1);
  const s = (x: any[]) => r2(sum(x, (y) => y.amount));
  const gross = r2(s(income) - s(cogs));
  return { income, other, cogs, opex, sales: s(income), cogsTotal: s(cogs), gross, opexTotal: s(opex), otherTotal: s(other), net: r2(gross + s(other) - s(opex)) };
}
async function profitLoss(p: Params): Promise<Report> {
  const x = await pnl(p.from, p.to); const T = (name: string, amount: number) => total({ name }, { amount });
  return { title: 'Profit & Loss', columns: [col('code', 'Code'), col('name', 'Account'), col('amount', 'Amount (NPR)', 'money')], rows: [
    group({ name: 'Revenue' }), ...x.income, T('Net sales', x.sales), group({ name: 'Cost of goods sold' }), ...x.cogs, T('Total cost of goods sold', x.cogsTotal), T('Gross profit', x.gross),
    group({ name: 'Operating expenses' }), ...x.opex, T('Total operating expenses', x.opexTotal), ...(x.other.length ? [group({ name: 'Other income' }), ...x.other] : []), T('Net profit before income tax', x.net),
  ], note: 'Production costs absorbed into stock appear as a credit in cost of goods sold. They offset the factory salaries, electricity and upkeep that were expensed when paid.' };
}
async function balanceSheet(p: Params): Promise<Report> {
  const b = await balances({ date: { $lt: addDays(p.to, 1) } }); const accs = await accounts();
  const pick = (t: string, s: number) => accs.filter((a) => a.type === t).map((a) => ({ code: a.code, name: a.name, amount: r2(s * (b.get(String(a._id))?.net ?? 0)) })).filter((x) => x.amount);
  const A = pick('asset', 1); const L = pick('liability', -1); const E = pick('equity', -1);
  const profit = r2(sum(accs.filter((a) => a.type === 'income' || a.type === 'expense'), (a) => -(b.get(String(a._id))?.net ?? 0)));
  const s = (x: any[]) => r2(sum(x, (y) => y.amount)); const T = (name: string, amount: number) => total({ name }, { amount });
  return { title: 'Balance Sheet', period: `As at ${iso(p.to)} (${toBS(p.to)} BS)`, columns: [col('code', 'Code'), col('name', 'Account'), col('amount', 'Amount (NPR)', 'money')], rows: [
    group({ name: 'Assets' }), ...A, T('Total assets', s(A)), group({ name: 'Liabilities' }), ...L, T('Total liabilities', s(L)),
    group({ name: 'Equity' }), ...E, { name: 'Accumulated profit', amount: profit }, T('Total equity', r2(s(E) + profit)), T('Total liabilities and equity', r2(s(L) + s(E) + profit)),
  ] };
}
async function cashFlow(p: Params): Promise<Report> {
  const accs = await accounts(); const cash = accs.filter((a) => a.isCash || a.isBank); const ids = new Set(cash.map((a) => String(a._id)));
  const b = await balances({ date: { $lt: p.from } }); const opening = r2(sum(cash, (a) => b.get(String(a._id))?.net ?? 0));
  const js = await JournalEntry.find({ date: range(p), 'lines.account': { $in: cash.map((a) => a._id) } }).lean() as any[];
  const byId = new Map(accs.map((a) => [String(a._id), a])); const buckets = new Map<string, { sec: string; amount: number }>();
  for (const j of js) for (const l of j.lines) {
    if (ids.has(String(l.account))) continue;
    // Direct method: each non-cash line explains part of the cash movement.
    const a = byId.get(String(l.account))!; const n = Number(a.code);
    const sec = n >= 1500 && n < 2000 ? 'Investing' : (n >= 2200 && n < 4000) ? 'Financing' : 'Operating';
    const name = a.code === ACC.receivable ? 'Received from customers' : a.code === ACC.payable ? 'Paid to suppliers' : a.code === ACC.salaryPayable ? 'Salaries paid' : a.name;
    const x = buckets.get(name) ?? { sec, amount: 0 }; x.amount = r2(x.amount + l.credit - l.debit); buckets.set(name, x);
  }
  const rows: any[] = []; let net = 0;
  for (const sec of ['Operating', 'Investing', 'Financing']) {
    const r = [...buckets].filter(([, v]) => v.sec === sec && v.amount).map(([name, v]) => ({ name, amount: v.amount })); const t = r2(sum(r, (x) => x.amount)); net = r2(net + t);
    rows.push(group({ name: `${sec} activities` }), ...r, total({ name: `Net cash from ${sec.toLowerCase()} activities` }, { amount: t }));
  }
  return { title: 'Cash Flow Statement', columns: [col('name', 'Particulars'), col('amount', 'Amount (NPR)', 'money')], rows: [...rows, total({ name: 'Net change in cash' }, { amount: net }), { name: 'Opening cash and bank', amount: opening }, total({ name: 'Closing cash and bank' }, { amount: r2(opening + net) })] };
}

async function ledger(title: string, match: any, lineMatch: (l: any) => boolean, p: Params, sign = 1): Promise<Report> {
  const before = await JournalEntry.find({ ...match, date: { $lt: p.from } }).select('lines').lean() as any[];
  let bal = r2(sum(before, (j) => sum(j.lines.filter(lineMatch), (l: any) => sign * (l.debit - l.credit)))); const open = bal;
  const js = await JournalEntry.find({ ...match, date: range(p) }).sort({ date: 1, _id: 1 }).populate('lines.account', 'code name').lean() as any[];
  const rows: any[] = [group({ narration: 'Opening balance', balance: open })]; let dr = 0; let cr = 0;
  for (const j of js) for (const l of j.lines.filter((x: any) => lineMatch({ ...x, account: x.account?._id ?? x.account }))) {
    bal = r2(bal + sign * (l.debit - l.credit)); dr += l.debit; cr += l.credit;
    rows.push({ date: j.date, bs: toBS(j.date), voucher: j.no, refNo: j.refNo, narration: j.narration, debit: l.debit, credit: l.credit, balance: bal });
  }
  rows.push(total({ narration: 'Closing balance' }, { debit: r2(dr), credit: r2(cr), balance: bal }));
  return { title, columns: [col('date', 'Date (AD)', 'date'), col('bs', 'Date (BS)'), col('voucher', 'Journal'), col('refNo', 'Reference'), col('narration', 'Particulars'), col('debit', 'Debit', 'money'), col('credit', 'Credit', 'money'), col('balance', 'Balance', 'money')], rows };
}
async function generalLedger(p: Params) {
  if (!p.account) throw bad('Choose an account');
  const a = await Account.findById(p.account).lean() as any;
  return ledger(`General Ledger: ${a.code} ${a.name}`, { 'lines.account': a._id }, (l) => String(l.account) === String(a._id), p);
}
async function moneyBook(p: Params, f: 'isCash' | 'isBank') {
  const accs = await Account.find({ [f]: true, ...(p.account ? { _id: p.account } : {}) }).lean() as any[]; const ids = accs.map((a) => String(a._id));
  return ledger(f === 'isCash' ? 'Cash Book' : 'Bank Book', { 'lines.account': { $in: accs.map((a) => a._id) } }, (l) => ids.includes(String(l.account)), p);
}
async function partyLedger(p: Params, kind: 'supplier' | 'customer') {
  if (!p.party) throw bad(`Choose a ${kind}`);
  const d = await (kind === 'supplier' ? Supplier : Customer).findById(p.party).lean() as any;
  const ctl = await Account.findOne({ code: kind === 'supplier' ? ACC.payable : ACC.receivable }).lean() as any;
  return ledger(`${kind === 'supplier' ? 'Supplier' : 'Customer'} Ledger: ${d.name}`, { 'lines.party': oid(p.party) }, (l) => String(l.party) === p.party && String(l.account) === String(ctl._id), p, kind === 'supplier' ? -1 : 1);
}
async function ageing(M: any, field: string, title: string, p: Params): Promise<Report> {
  const inv = await M.find({ status: { $in: ['posted', 'partially_paid'] }, date: { $lt: addDays(p.to, 1) } }).populate(field, 'name code').lean() as any[];
  const by = new Map<string, any>();
  for (const i of inv) {
    const k = String(i[field]._id); const r = by.get(k) ?? { party: i[field].name, current: 0, d30: 0, d60: 0, d90: 0, over: 0, total: 0 };
    const days = Math.floor((p.to.getTime() - new Date(i.dueDate).getTime()) / 86400000); const b = days <= 0 ? 'current' : days <= 30 ? 'd30' : days <= 60 ? 'd60' : days <= 90 ? 'd90' : 'over';
    r[b] = r2(r[b] + i.balance); r.total = r2(r.total + i.balance); by.set(k, r);
  }
  const rows = [...by.values()].sort((a, b) => b.total - a.total); const keys = ['current', 'd30', 'd60', 'd90', 'over', 'total'];
  return { title, period: `Open invoices, aged to ${iso(p.to)}`, columns: [col('party', field === 'supplier' ? 'Supplier' : 'Customer'), col('current', 'Not due', 'money'), col('d30', '1-30 days', 'money'), col('d60', '31-60 days', 'money'), col('d90', '61-90 days', 'money'), col('over', 'Over 90 days', 'money'), col('total', 'Total', 'money')],
    rows: [...rows, total({ party: 'Total' }, Object.fromEntries(keys.map((k) => [k, r2(sum(rows, (r) => r[k]))])))], note: 'Uses today\'s open balances. Unallocated advances are shown in the party ledger, not here.' };
}
async function vatRegister(p: Params): Promise<Report> {
  const st = { $in: ['posted', 'partially_paid', 'paid'] };
  const s = await SalesInvoice.find({ date: range(p), status: { $in: ['posted', 'partially_paid', 'paid', 'cancelled'] } }).sort({ date: 1, no: 1 }).lean() as any[];
  const b = await PurchaseInvoice.find({ date: range(p), status: st }).sort({ date: 1 }).populate('supplier', 'name panNo').lean() as any[];
  const S = s.map((i) => { const z = i.status === 'cancelled' ? 0 : 1; return { date: i.date, bs: toBS(i.date), no: i.no, party: i.buyerName, pan: i.buyerPan, exempt: z * i.nonTaxableAmount, taxable: z * i.taxableAmount, vat: z * i.vatAmount, total: z * i.total, status: i.status }; });
  const B = b.map((i) => ({ date: i.date, bs: toBS(i.date), no: i.supplierInvoiceNo, party: i.supplier?.name, pan: i.supplier?.panNo, exempt: i.nonTaxableAmount, taxable: i.taxableAmount, vat: i.vatAmount, total: i.total, status: i.status }));
  const T = (label: string, r: any[]) => total({ party: label }, Object.fromEntries(['exempt', 'taxable', 'vat', 'total'].map((k) => [k, r2(sum(r, (x) => x[k]))])));
  const accs = await accounts(); const m = await balances({ date: range(p) }); const net = (c: string) => m.get(String(accs.find((a) => a.code === c)?._id))?.net ?? 0;
  return { title: 'VAT Register', columns: [col('date', 'Date (AD)', 'date'), col('bs', 'Date (BS)'), col('no', 'Invoice'), col('party', 'Party'), col('pan', 'PAN'), col('exempt', 'Non-taxable', 'money'), col('taxable', 'Taxable', 'money'), col('vat', 'VAT', 'money'), col('total', 'Total', 'money'), col('status', 'Status', 'status')],
    rows: [group({ party: 'Sales' }), ...S, T('Output VAT', S), group({ party: 'Purchases' }), ...B, T('Input VAT', B), total({ party: 'Net VAT payable per ledger (includes expenses and returns)' }, { vat: r2(-net(ACC.vatPayable) - net(ACC.vatReceivable)) })],
    note: 'Manual tax record. Nothing is submitted to IRD or CBMS.' };
}
async function tdsRegister(p: Params) {
  const a = await Account.findOne({ code: ACC.tdsPayable }).lean() as any;
  return { ...(await ledger('TDS Payable Register', { 'lines.account': a._id }, (l) => String(l.account) === String(a._id), p, -1)), note: 'Manual tax record. Nothing is submitted to IRD.' };
}

async function stockValuation(_p: Params): Promise<Report> {
  const ls = await StockLayer.aggregate([{ $match: { qtyRemaining: { $gt: 0 } } }, { $group: { _id: { item: '$item', warehouse: '$warehouse' }, qty: { $sum: '$qtyRemaining' }, value: { $sum: '$valueRemaining' } } },
    { $lookup: { from: 'items', localField: '_id.item', foreignField: '_id', as: 'i' } }, { $lookup: { from: 'warehouses', localField: '_id.warehouse', foreignField: '_id', as: 'w' } }, { $unwind: '$i' }, { $unwind: '$w' }, { $sort: { 'i.category': 1, 'i.code': 1 } }]);
  const rows: any[] = ls.map((l: any) => ({ category: l.i.category, code: l.i.code, item: l.i.name, warehouse: l.w.name, qty: r3(l.qty), uom: l.i.uom, rate: r4(l.value / l.qty), value: r2(l.value) }));
  for (const b of await ProductionBatch.find({ status: 'in_progress' }).lean() as any[]) rows.push({ category: 'wip', code: b.batchNo, item: 'Work in progress', warehouse: 'Production floor', qty: b.seedInputKg, uom: 'KG', rate: r4(b.costs.material / b.seedInputKg), value: b.costs.material });
  return { title: 'Stock Valuation (FIFO)', period: `As at ${iso(today())}`, columns: [col('category', 'Category', 'status'), col('code', 'Code'), col('item', 'Item'), col('warehouse', 'Warehouse'), col('qty', 'Quantity', 'qty'), col('uom', 'Unit'), col('rate', 'Avg. rate', 'money'), col('value', 'Value', 'money')], rows: [...rows, total({ item: 'Total stock value' }, { value: r2(sum(rows, (r) => r.value)) })] };
}
async function stockMovement(p: Params): Promise<Report> {
  const g = await StockMovement.aggregate([{ $match: { date: { $lt: addDays(p.to, 1) } } }, { $group: { _id: '$item',
    open: { $sum: { $cond: [{ $lt: ['$date', p.from] }, '$qty', 0] } }, in: { $sum: { $cond: [{ $and: [{ $gte: ['$date', p.from] }, { $gt: ['$qty', 0] }] }, '$qty', 0] } }, out: { $sum: { $cond: [{ $and: [{ $gte: ['$date', p.from] }, { $lt: ['$qty', 0] }] }, { $abs: '$qty' }, 0] } } } },
    { $lookup: { from: 'items', localField: '_id', foreignField: '_id', as: 'i' } }, { $unwind: '$i' }, { $sort: { 'i.category': 1, 'i.code': 1 } }]);
  return { title: 'Stock Movement Summary', columns: [col('category', 'Category', 'status'), col('code', 'Code'), col('item', 'Item'), col('uom', 'Unit'), col('open', 'Opening', 'qty'), col('in', 'In', 'qty'), col('out', 'Out', 'qty'), col('close', 'Closing', 'qty')],
    rows: g.map((r: any) => ({ category: r.i.category, code: r.i.code, item: r.i.name, uom: r.i.uom, open: r3(r.open), in: r3(r.in), out: r3(r.out), close: r3(r.open + r.in - r.out) })) };
}
export async function lowStockRows() {
  const lv = await StockLevel.aggregate([{ $group: { _id: '$item', onHand: { $sum: '$onHand' }, reserved: { $sum: '$reserved' } } }]); const m = new Map(lv.map((l: any) => [String(l._id), l]));
  return (await Item.find({ isActive: true, reorderLevel: { $gt: 0 } }).sort({ code: 1 }).lean() as any[]).map((i) => ({ _id: i._id, code: i.code, item: i.name, category: i.category, uom: i.uom, onHand: r3(m.get(String(i._id))?.onHand ?? 0), reorderLevel: i.reorderLevel, reorderQty: i.reorderQty })).filter((r) => r.onHand <= r.reorderLevel);
}
async function lowStock(): Promise<Report> {
  return { title: 'Low Stock', period: `As at ${iso(today())}`, columns: [col('code', 'Code'), col('item', 'Item'), col('category', 'Category', 'status'), col('onHand', 'On hand', 'qty'), col('uom', 'Unit'), col('reorderLevel', 'Reorder level', 'qty'), col('reorderQty', 'Suggested order', 'qty')], rows: await lowStockRows() };
}
async function expiry(): Promise<Report> {
  const ls = await StockLayer.find({ qtyRemaining: { $gt: 0 }, expiryDate: { $lt: addDays(today(), 90) } }).sort({ expiryDate: 1 }).populate('item', 'name uom').lean() as any[];
  return { title: 'Stock Expiring Within 90 Days', columns: [col('batchNo', 'Batch'), col('item', 'Item'), col('qty', 'Quantity', 'qty'), col('uom', 'Unit'), col('expiryDate', 'Expires', 'date'), col('days', 'Days left', 'qty')], rows: ls.map((l) => ({ batchNo: l.batchNo, item: l.item.name, uom: l.item.uom, qty: l.qtyRemaining, expiryDate: l.expiryDate, days: Math.round((l.expiryDate - today().getTime()) / 86400000) })) };
}
async function reconciliation(): Promise<Report> {
  const accs = await accounts(); const b = await balances({}); const v = await StockLayer.aggregate([{ $match: { qtyRemaining: { $gt: 0 } } }, { $lookup: { from: 'items', localField: 'item', foreignField: '_id', as: 'i' } }, { $unwind: '$i' }, { $group: { _id: '$i.category', v: { $sum: '$valueRemaining' } } }]);
  const gl = (c: string) => b.get(String(accs.find((a) => a.code === c)?._id))?.net ?? 0; const rows: any[] = [];
  const add = (name: string, sub: number, g: number) => rows.push({ name, sub: r2(sub), gl: r2(g), diff: r2(sub - g), status: Math.abs(r2(sub - g)) < 0.01 ? 'matched' : 'mismatch' });
  for (const c of ['raw_material', 'packaging', 'bulk_oil', 'cake', 'finished']) add(`Stock: ${c.replace('_', ' ')}`, v.find((x: any) => x._id === c)?.v ?? 0, gl(inventoryAcc(c)));
  add('Work in progress', sum(await ProductionBatch.find({ status: 'in_progress' }).lean() as any[], (x) => x.costs.material), gl(ACC.wip));
  add('Customer balances', sum(await Customer.find().lean() as any[], (x) => x.outstanding), gl(ACC.receivable)); add('Supplier balances', sum(await Supplier.find().lean() as any[], (x) => x.outstanding), -gl(ACC.payable));
  return { title: 'Ledger Reconciliation', period: `As at ${iso(today())}`, columns: [col('name', 'Area'), col('sub', 'Sub-ledger', 'money'), col('gl', 'General ledger', 'money'), col('diff', 'Difference', 'money'), col('status', 'Status', 'status')], rows };
}

async function batchCosting(p: Params): Promise<Report> {
  const bs = await ProductionBatch.find({ status: 'completed', completedOn: range(p) }).sort({ completedOn: 1 }).lean() as any[]; const k = (f: (b: any) => number) => r2(sum(bs, f));
  return { title: 'Batch Costing & Joint Cost Allocation', columns: [col('batchNo', 'Batch'), col('date', 'Completed', 'date'), col('seed', 'Seed kg', 'qty'), col('oil', 'Oil kg', 'qty'), col('cake', 'Cake kg', 'qty'), col('waste', 'Wastage %', 'pct'), col('total', 'Batch cost', 'money'), col('oilCost', 'Oil cost', 'money'), col('cakeCost', 'Cake cost', 'money'), col('oilKg', 'Oil / kg', 'money'), col('oilL', 'Oil / litre', 'money'), col('cakeKg', 'Cake / kg', 'money'), col('margin', 'Gross margin', 'money'), col('marginPct', 'Margin %', 'pct')],
    rows: [...bs.map((b) => ({ batchNo: b.batchNo, date: b.completedOn, seed: b.seedInputKg, oil: b.oilOutputKg, cake: b.cakeOutputKg, waste: b.wastagePct, total: b.costs.total, oilCost: b.costing.oilCost, cakeCost: b.costing.cakeCost, oilKg: b.costing.oilCostPerKg, oilL: b.costing.oilCostPerLitre, cakeKg: b.costing.cakeCostPerKg, margin: b.costing.grossMargin, marginPct: b.costing.grossMarginPct })),
      total({ batchNo: 'Total' }, { seed: k((b) => b.seedInputKg), oil: k((b) => b.oilOutputKg), cake: k((b) => b.cakeOutputKg), total: k((b) => b.costs.total), oilCost: k((b) => b.costing.oilCost), cakeCost: k((b) => b.costing.cakeCost), margin: k((b) => b.costing.grossMargin) })],
    note: 'Gross margin here is expected margin at the selling prices used for costing. See Product Profitability for margin on actual sales.' };
}
async function machinePerformance(p: Params): Promise<Report> {
  const g = await ProductionBatch.aggregate([{ $match: { status: 'completed', completedOn: range(p) } }, { $unwind: '$runs' }, { $group: { _id: '$runs.machine', batches: { $sum: 1 }, seed: { $sum: '$runs.seedInputKg' }, oil: { $sum: '$runs.oilOutputKg' }, cake: { $sum: '$runs.cakeOutputKg' }, hours: { $sum: '$runs.runningHours' }, down: { $sum: '$runs.downtimeHours' } } }]);
  const ms = await Machine.find().sort({ code: 1 }).lean() as any[];
  return { title: 'Machine Performance', columns: [col('code', 'Machine'), col('name', 'Name'), col('batches', 'Batches', 'qty'), col('seed', 'Seed kg', 'qty'), col('oil', 'Oil kg', 'qty'), col('cake', 'Cake kg', 'qty'), col('yield', 'Oil yield %', 'pct'), col('hours', 'Running h', 'qty'), col('down', 'Downtime h', 'qty'), col('eff', 'Efficiency %', 'pct'), col('avail', 'Availability %', 'pct')],
    rows: ms.map((m) => { const x = g.find((y: any) => String(y._id) === String(m._id)) ?? { batches: 0, seed: 0, oil: 0, cake: 0, hours: 0, down: 0 };
      return { code: m.code, name: m.name, batches: x.batches, seed: r3(x.seed), oil: r3(x.oil), cake: r3(x.cake), yield: x.seed ? r2((x.oil / x.seed) * 100) : 0, hours: r2(x.hours), down: r2(x.down), eff: x.hours ? r2((x.seed / (x.hours * m.capacityKgPerHour)) * 100) : 0, avail: x.hours ? r2((x.hours / (x.hours + x.down)) * 100) : 0 }; }), note: 'Efficiency = seed crushed ÷ (rated capacity × running hours).' };
}
async function productProfit(p: Params): Promise<Report> {
  const rev = await SalesInvoice.aggregate([{ $match: { status: { $in: ['posted', 'partially_paid', 'paid'] }, date: range(p) } }, { $unwind: '$lines' }, { $group: { _id: '$lines.item', qty: { $sum: '$lines.qty' }, rev: { $sum: '$lines.amount' } } }]);
  const ids = new Set(rev.map((r: any) => String(r._id)));
  const c = await StockMovement.aggregate([{ $match: { sourceType: 'Dispatch', date: range(p) } }, { $group: { _id: '$item', qty: { $sum: '$qty' }, cost: { $sum: '$value' } } }]); c.forEach((x: any) => ids.add(String(x._id)));
  const items = await Item.find({ _id: { $in: [...ids] } }).sort({ category: 1, code: 1 }).lean() as any[];
  const rows = items.map((i) => { const r = rev.find((x: any) => String(x._id) === String(i._id)); const k = c.find((x: any) => String(x._id) === String(i._id)); const R = r2(r?.rev ?? 0); const C = r2(-(k?.cost ?? 0)) || 0; return { code: i.code, item: i.name, invoiced: r3(r?.qty ?? 0), dispatched: r3(-(k?.qty ?? 0)), uom: i.uom, revenue: R, cost: C, margin: r2(R - C), pct: R ? r2(((R - C) / R) * 100) : 0 }; });
  const s = (k: string) => r2(sum(rows, (r: any) => r[k]));
  return { title: 'Product Profitability', columns: [col('code', 'Code'), col('item', 'Product'), col('invoiced', 'Invoiced qty', 'qty'), col('dispatched', 'Dispatched qty', 'qty'), col('uom', 'Unit'), col('revenue', 'Revenue (ex VAT)', 'money'), col('cost', 'FIFO cost', 'money'), col('margin', 'Gross margin', 'money'), col('pct', 'Margin %', 'pct')], rows: [...rows, total({ item: 'Total' }, { revenue: s('revenue'), cost: s('cost'), margin: s('margin'), pct: s('revenue') ? r2((s('margin') / s('revenue')) * 100) : 0 })], note: 'Revenue is counted at invoice and cost at dispatch, so margins shift when the two fall in different periods.' };
}
async function register(M: any, field: string, title: string, p: Params, noKey = 'no'): Promise<Report> {
  const r = await M.find({ status: { $in: ['posted', 'partially_paid', 'paid'] }, date: range(p) }).sort({ date: 1 }).populate(field, 'name').lean() as any[];
  const rows = r.map((i) => ({ date: i.date, no: i[noKey], party: i[field]?.name, sub: i.subTotal, disc: i.discountTotal, vat: i.vatAmount, total: i.total, balance: i.balance, status: i.status })); const s = (k: string) => r2(sum(rows, (x: any) => x[k]));
  return { title, columns: [col('date', 'Date', 'date'), col('no', 'Invoice'), col('party', field === 'customer' ? 'Customer' : 'Supplier'), col('sub', 'Gross', 'money'), col('disc', 'Discount', 'money'), col('vat', 'VAT', 'money'), col('total', 'Total', 'money'), col('balance', 'Outstanding', 'money'), col('status', 'Status', 'status')], rows: [...rows, total({ party: 'Total' }, { sub: s('sub'), disc: s('disc'), vat: s('vat'), total: s('total'), balance: s('balance') })] };
}
async function byParty(M: any, field: string, title: string, p: Params): Promise<Report> {
  const reg = await M.find({ status: { $in: ['posted', 'partially_paid', 'paid'] }, date: range(p) }).populate(field, 'name code').lean() as any[]; const m = new Map<string, any>();
  for (const i of reg) { const k = String(i[field]._id); const r = m.get(k) ?? { code: i[field].code, party: i[field].name, count: 0, net: 0, total: 0 }; r.count++; r.net = r2(r.net + i.taxableAmount + i.nonTaxableAmount); r.total = r2(r.total + i.total); m.set(k, r); }
  const rows = [...m.values()].sort((a, b) => b.net - a.net); const T = sum(rows, (r) => r.net);
  return { title, columns: [col('code', 'Code'), col('party', field === 'customer' ? 'Customer' : 'Supplier'), col('count', 'Invoices', 'qty'), col('net', 'Net of VAT', 'money'), col('total', 'Total', 'money'), col('share', 'Share %', 'pct')], rows: [...rows.map((r) => ({ ...r, share: T ? r2((r.net / T) * 100) : 0 })), total({ party: 'Total' }, { net: r2(T), total: r2(sum(rows, (r) => r.total)) })] };
}
async function campaigns(p: Params): Promise<Report> {
  const c = await Campaign.find({ startDate: { $lt: addDays(p.to, 1) }, $or: [{ endDate: null }, { endDate: { $gte: p.from } }] }).sort({ startDate: 1 }).lean() as any[];
  return { title: 'Campaign Performance', columns: [col('name', 'Campaign'), col('channel', 'Channel', 'status'), col('budget', 'Budget', 'money'), col('spent', 'Spent', 'money'), col('impressions', 'Impressions', 'qty'), col('clicks', 'Clicks', 'qty'), col('ctr', 'CTR %', 'pct'), col('leads', 'Leads', 'qty'), col('cpl', 'Cost / lead', 'money'), col('conversions', 'Conversions', 'qty'), col('revenue', 'Revenue', 'money')],
    rows: c.map((x) => ({ ...x, ctr: x.impressions ? r2((x.clicks / x.impressions) * 100) : 0, cpl: x.leads ? r2(x.spent / x.leads) : 0 })), note: 'Figures are typed in by the marketing team. No ad platform is connected.' };
}

export const REPORTS: Record<string, { title: string; group: string; perm: string; needs?: string; run: (p: Params) => Promise<Report> }> = {
  'trial-balance': { title: 'Trial Balance', group: 'Finance', perm: 'finance:view', run: trialBalance },
  'profit-loss': { title: 'Profit & Loss', group: 'Finance', perm: 'finance:view', run: profitLoss },
  'balance-sheet': { title: 'Balance Sheet', group: 'Finance', perm: 'finance:view', run: balanceSheet },
  'cash-flow': { title: 'Cash Flow', group: 'Finance', perm: 'finance:view', run: cashFlow },
  'general-ledger': { title: 'General Ledger', group: 'Finance', perm: 'finance:view', needs: 'account', run: generalLedger },
  'cash-book': { title: 'Cash Book', group: 'Finance', perm: 'finance:view', run: (p) => moneyBook(p, 'isCash') },
  'bank-book': { title: 'Bank Book', group: 'Finance', perm: 'finance:view', run: (p) => moneyBook(p, 'isBank') },
  'receivable-ageing': { title: 'Receivable Ageing', group: 'Finance', perm: 'invoices:view', run: (p) => ageing(SalesInvoice, 'customer', 'Accounts Receivable Ageing', p) },
  'payable-ageing': { title: 'Payable Ageing', group: 'Finance', perm: 'finance:view', run: (p) => ageing(PurchaseInvoice, 'supplier', 'Accounts Payable Ageing', p) },
  'customer-ledger': { title: 'Customer Ledger', group: 'Finance', perm: 'invoices:view', needs: 'customer', run: (p) => partyLedger(p, 'customer') },
  'supplier-ledger': { title: 'Supplier Ledger', group: 'Finance', perm: 'finance:view', needs: 'supplier', run: (p) => partyLedger(p, 'supplier') },
  reconciliation: { title: 'Ledger Reconciliation', group: 'Finance', perm: 'finance:view', run: reconciliation },
  'vat-register': { title: 'VAT Register', group: 'Tax', perm: 'finance:view', run: vatRegister },
  'tds-register': { title: 'TDS Register', group: 'Tax', perm: 'finance:view', run: tdsRegister },
  'stock-valuation': { title: 'Stock Valuation', group: 'Inventory', perm: 'costing:view', run: stockValuation },
  'stock-movement': { title: 'Stock Movement', group: 'Inventory', perm: 'inventory:view', run: stockMovement },
  'low-stock': { title: 'Low Stock', group: 'Inventory', perm: 'inventory:view', run: lowStock },
  expiry: { title: 'Expiring Stock', group: 'Inventory', perm: 'inventory:view', run: expiry },
  'batch-costing': { title: 'Batch Costing', group: 'Production', perm: 'costing:view', run: batchCosting },
  'machine-performance': { title: 'Machine Performance', group: 'Production', perm: 'machines:view', run: machinePerformance },
  'product-profitability': { title: 'Product Profitability', group: 'Production', perm: 'costing:view', run: productProfit },
  'sales-register': { title: 'Sales Register', group: 'Sales', perm: 'invoices:view', run: (p) => register(SalesInvoice, 'customer', 'Sales Register', p) },
  'sales-by-customer': { title: 'Sales by Customer', group: 'Sales', perm: 'invoices:view', run: (p) => byParty(SalesInvoice, 'customer', 'Sales by Customer', p) },
  'purchase-register': { title: 'Purchase Register', group: 'Purchase', perm: 'purchases:view', run: (p) => register(PurchaseInvoice, 'supplier', 'Purchase Register', p) },
  'purchase-by-supplier': { title: 'Purchases by Supplier', group: 'Purchase', perm: 'purchases:view', run: (p) => byParty(PurchaseInvoice, 'supplier', 'Purchases by Supplier', p) },
  'campaign-performance': { title: 'Campaign Performance', group: 'Marketing', perm: 'marketing:view', run: campaigns },
};
export async function runReport(key: string, p: Params) {
  const r = await REPORTS[key].run(p);
  return { period: `${iso(p.from)} to ${iso(p.to)} (${toBS(p.from)} to ${toBS(p.to)} BS, FY ${fiscalYear(p.to).label})`, ...r };
}
export { Dispatch };
