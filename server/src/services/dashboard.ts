import { Approval, Campaign, Dispatch, Lead, Machine, ProductionBatch, PurchaseInvoice, SalesInvoice, SalesOrder, StockLayer, Customer, Account } from '../models/index.js';
import { can } from '../utils/context.js';
import { addDays, dayUtc, fiscalYear, today } from '../utils/date.js';
import { r2, sum } from '../utils/num.js';
import { accountBalance } from './accounting.js';
import { lowStockRows, pnl } from './reports.js';

const LIVE = { $in: ['posted', 'partially_paid', 'paid'] };
/** Each block is built only for users who may see that data. */
export async function dashboard() {
  const t = today(); const month = dayUtc(t.getUTCFullYear(), t.getUTCMonth(), 1); const start = dayUtc(t.getUTCFullYear(), t.getUTCMonth() - 5, 1); const out: any = { asOf: t };
  const months = Array.from({ length: 6 }, (_, i) => { const d = dayUtc(start.getUTCFullYear(), start.getUTCMonth() + i, 1); return { key: d.toISOString().slice(0, 7), label: d.toLocaleString('en', { month: 'short', timeZone: 'UTC' }) }; });
  const monthly = (M: any, dateField: string, match: any, field: any) => M.aggregate([{ $match: { ...match, [dateField]: { $gte: start } } }, { $group: { _id: { $dateToString: { format: '%Y-%m', date: `$${dateField}` } }, v: { $sum: field } } }]);
  const at = (rows: any[], k: string) => r2(rows.find((r) => r._id === k)?.v ?? 0);
  if (can('invoices:view')) {
    const net = { $add: ['$taxableAmount', '$nonTaxableAmount'] }; const s = await monthly(SalesInvoice, 'date', { status: LIVE }, net); const p = can('purchases:view') ? await monthly(PurchaseInvoice, 'date', { status: LIVE }, net) : [];
    const top = await SalesInvoice.aggregate([{ $match: { status: LIVE, date: { $gte: fiscalYear(t).start } } }, { $unwind: '$lines' }, { $group: { _id: '$lines.item', v: { $sum: '$lines.amount' } } }, { $sort: { v: -1 } }, { $limit: 5 }, { $lookup: { from: 'items', localField: '_id', foreignField: '_id', as: 'i' } }]);
    const cs = await Customer.find({ outstanding: { $gt: 0 } }).lean() as any[]; const due = await SalesInvoice.find({ status: { $in: ['posted', 'partially_paid'] }, dueDate: { $lt: t } }).lean() as any[];
    out.sales = { thisMonth: at(s, month.toISOString().slice(0, 7)), lastMonth: at(s, months[4].key), receivable: r2(sum(cs, (c) => c.outstanding)), overdue: r2(sum(due, (d) => d.balance)), overdueCount: due.length, showPurchases: can('purchases:view'),
      trend: months.map((m) => ({ month: m.label, sales: at(s, m.key), purchases: at(p, m.key) })), topProducts: top.map((x: any) => ({ name: x.i[0]?.name, value: r2(x.v) })) };
  }
  if (can('sales:view')) out.orders = { open: await SalesOrder.countDocuments({ status: { $in: ['confirmed', 'partially_dispatched'] } }), pending: await SalesOrder.countDocuments({ status: 'pending' }), inTransit: await Dispatch.countDocuments({ status: 'dispatched' }) };
  if (can('finance:view')) {
    const m = await pnl(month, t); const y = await pnl(fiscalYear(t).start, t); let cash = 0; const accs = [];
    for (const a of await Account.find({ $or: [{ isCash: true }, { isBank: true }] }).sort({ code: 1 }).lean() as any[]) { const b = await accountBalance(a._id); cash += b; accs.push({ name: a.name, balance: b }); }
    out.finance = { cash: r2(cash), accounts: accs, monthGross: m.gross, monthNet: m.net, fyLabel: fiscalYear(t).label, fySales: y.sales, fyGross: y.gross, fyNet: y.net };
  }
  if (can('production:view')) {
    const bs = await ProductionBatch.find({ status: 'completed', completedOn: { $gte: start } }).lean() as any[]; const cur = bs.filter((b) => b.completedOn >= month); const k = (a: any[], f: string) => r2(sum(a, (b) => b[f]));
    out.production = { seed: k(cur, 'seedInputKg'), oil: k(cur, 'oilOutputKg'), cake: k(cur, 'cakeOutputKg'), yieldPct: k(cur, 'seedInputKg') ? r2((k(cur, 'oilOutputKg') / k(cur, 'seedInputKg')) * 100) : 0, wastagePct: k(cur, 'seedInputKg') ? r2((k(cur, 'wastageKg') / k(cur, 'seedInputKg')) * 100) : 0,
      active: await ProductionBatch.countDocuments({ status: 'in_progress' }), awaitingQc: await ProductionBatch.countDocuments({ qcStatus: 'pending' }),
      trend: months.map((m) => { const x = bs.filter((b) => b.completedOn.toISOString().slice(0, 7) === m.key); return { month: m.label, oil: k(x, 'oilOutputKg'), cake: k(x, 'cakeOutputKg') }; }),
      recent: await ProductionBatch.find().sort({ date: -1, _id: -1 }).limit(5).select('batchNo date status qcStatus seedInputKg oilOutputKg oilYieldPct').lean() };
  }
  if (can('machines:view')) out.machines = await Machine.find().sort({ code: 1 }).select('code name status runningHours downtimeHours seedInputKg oilOutputKg serviceIntervalHours hoursAtLastService').lean();
  if (can('inventory:view')) {
    out.lowStock = (await lowStockRows()).slice(0, 8);
    if (can('costing:view')) out.stockValue = await StockLayer.aggregate([{ $match: { qtyRemaining: { $gt: 0 } } }, { $lookup: { from: 'items', localField: 'item', foreignField: '_id', as: 'i' } }, { $unwind: '$i' }, { $group: { _id: '$i.category', value: { $sum: '$valueRemaining' } } }, { $project: { _id: 0, category: '$_id', value: { $round: ['$value', 2] } } }, { $sort: { value: -1 } }]);
  }
  if (can('marketing:view')) {
    const cs = await Campaign.find({ status: { $in: ['active', 'planned'] } }).sort({ startDate: -1 }).limit(5).lean() as any[]; const leads = await Lead.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]);
    out.marketing = { campaigns: cs, leads: Object.fromEntries(leads.map((l: any) => [l._id, l.n])), followUps: await Lead.countDocuments({ status: { $in: ['new', 'contacted', 'qualified'] }, followUpOn: { $lt: addDays(t, 1) } }) };
  }
  const pend = (await Approval.find({ status: 'pending' }).sort({ createdAt: -1 }).lean() as any[]).filter((a) => can(a.permission)); out.approvals = { count: pend.length, items: pend.slice(0, 5) };
  return out;
}
