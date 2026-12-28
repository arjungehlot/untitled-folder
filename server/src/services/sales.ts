import { Customer, Dispatch, Item, Quotation, SalesInvoice, SalesOrder } from '../models/index.js';
import { addDays, today } from '../utils/date.js';
import { bad, conflict, notFound } from '../utils/errors.js';
import { money, r2, r3, sum } from '../utils/num.js';
import { ACC, cogsAcc, inventoryAcc, post, reverseSource, salesAcc, type Line } from './accounting.js';
import { cancelApproval, registerApproval, requestApproval } from './approvals.js';
import { audit, nextNo, notify } from './core.js';
import { issue, release, reserve, restore } from './inventory.js';
import { need, settle } from './purchase.js';
import { getSettings } from './settings.js';
import { calcLine, priceLines, totalLines } from './trade.js';

const get = async (M: any, id: any) => { const d = await M.findById(id); if (!d) throw notFound(); return d; };
async function activeCustomer(id: any) { const c = await get(Customer, id); if (!c.isActive) throw bad(`${c.name} is inactive`); return c; }
async function saleBody(b: any) {
  await activeCustomer(b.customer);
  const cats = await Item.find({ _id: { $in: b.lines.map((l: any) => l.item) }, category: { $in: ['raw_material', 'packaging'] } }).lean() as any[];
  if (cats.length) throw bad(`${cats[0].name} is not a product for sale`);
  return { ...b, ...(await priceLines(b.lines, { side: 'sale' })) };
}

// ---- Quotations
export async function quoteBody(b: any) {
  const { sales } = await getSettings();
  return { ...(await saleBody(b)), validUntil: b.validUntil ?? addDays(b.date, sales.quotationValidDays) };
}
export async function createQuotation(b: any) {
  const [d] = await Quotation.create([{ ...(await quoteBody(b)), no: await nextNo('QT', b.date) }]);
  await audit('create', 'Quotation', d); return d;
}
export async function quoteStatus(id: string, to: 'sent' | 'accepted' | 'rejected') {
  const d = await get(Quotation, id); need(d, ...(to === 'sent' ? ['draft'] : ['draft', 'sent']));
  if (to === 'accepted' && d.validUntil < today()) throw bad('This quotation has expired');
  d.status = to; await d.save(); await audit(to, 'Quotation', d); return d;
}
export async function convertQuotation(id: string, b: any) {
  const d = await get(Quotation, id); need(d, 'accepted');
  const so = await createSO({ date: today(), customer: d.customer, warehouse: b.warehouse, deliveryDate: b.deliveryDate, quotation: d._id, terms: d.terms, lines: d.lines.map((l: any) => ({ item: l.item, qty: l.qty, rate: l.rate, discountPct: l.discountPct, taxable: l.taxable })) });
  d.status = 'converted'; d.salesOrder = so._id; await d.save(); return so;
}

// ---- Sales orders
export const soBody = saleBody;
export async function createSO(b: any) {
  const [d] = await SalesOrder.create([{ ...(await soBody(b)), no: await nextNo('SO', b.date) }]);
  await audit('create', 'SalesOrder', d); return d;
}
export async function confirmSO(id: string) {
  const d = await get(SalesOrder, id); need(d, 'draft', 'rejected');
  const c = await activeCustomer(d.customer); const { sales } = await getSettings();
  const reasons: string[] = [];
  const maxDisc = Math.max(...d.lines.map((l: any) => l.discountPct));
  if (maxDisc > sales.maxDiscountPct) reasons.push(`Discount of ${maxDisc}% is above the ${sales.maxDiscountPct}% limit`);
  if (sales.enforceCreditLimit) {
    const open = await SalesOrder.find({ customer: c._id, _id: { $ne: d._id }, status: { $in: ['confirmed', 'partially_dispatched', 'dispatched'] } }).lean() as any[];
    const uninvoiced = r2(sum(open, (o) => sum(o.lines as any[], (l) => (l.qty ? ((l.amount + l.vat) * (l.qty - l.invoicedQty)) / l.qty : 0))));
    const exposure = r2(c.outstanding + uninvoiced + d.total);
    if (exposure > c.creditLimit) reasons.push(`Credit exposure of NPR ${money(exposure)} is above the NPR ${money(c.creditLimit)} limit`);
  }
  if (reasons.length) {
    d.status = 'pending'; d.approvalReasons = reasons; await d.save();
    await requestApproval({ docType: 'SalesOrder', doc: d, amount: d.total, title: `Sales order for ${c.name}`, reason: reasons.join('. ') });
    return d;
  }
  return reserveSO(d);
}
async function reserveSO(d: any) {
  for (const l of d.lines) { await reserve(l.item, d.warehouse, l.qty); l.reservedQty = l.qty; }
  d.status = 'confirmed'; await d.save(); await audit('confirm', 'SalesOrder', d, { summary: 'Stock reserved' });
  return d;
}
registerApproval('SalesOrder', {
  permission: 'sales:approve', link: '/sales/orders',
  approve: async (id) => { const d = await get(SalesOrder, id); need(d, 'pending'); return reserveSO(d); },
  reject: (id) => SalesOrder.updateOne({ _id: id }, { status: 'rejected' }),
});
async function releaseAll(d: any) { for (const l of d.lines) { await release(l.item, d.warehouse, l.reservedQty); l.reservedQty = 0; } }
export async function cancelSO(id: string) {
  const d = await get(SalesOrder, id); need(d, 'draft', 'pending', 'confirmed', 'rejected');
  if (d.lines.some((l: any) => l.invoicedQty > 0)) throw conflict('Cancel the invoice before cancelling this order');
  if (await SalesInvoice.exists({ salesOrder: d._id, status: 'draft' }) || await Dispatch.exists({ salesOrder: d._id, status: 'draft' })) throw conflict('Delete the draft invoice or dispatch for this order first');
  await releaseAll(d); d.status = 'cancelled'; await d.save(); await cancelApproval(d._id); await audit('cancel', 'SalesOrder', d); return d;
}
export async function closeSO(id: string) {
  const d = await get(SalesOrder, id); need(d, 'partially_dispatched', 'dispatched');
  if (await Dispatch.exists({ salesOrder: d._id, status: { $in: ['draft', 'dispatched'] } })) throw conflict('Finish the open deliveries for this order first');
  if (d.lines.some((l: any) => l.invoicedQty < l.dispatchedQty)) throw conflict('Invoice the delivered goods before closing this order');
  await releaseAll(d); d.status = 'closed'; await d.save(); await audit('close', 'SalesOrder', d); return d;
}
function refresh(d: any) {
  const done = d.lines.every((l: any) => l.dispatchedQty >= l.qty - 0.001);
  d.status = done ? 'dispatched' : d.lines.some((l: any) => l.dispatchedQty > 0) ? 'partially_dispatched' : 'confirmed';
}

// ---- Dispatch
async function dispatchBody(b: any) {
  const so = await get(SalesOrder, b.salesOrder); need(so, 'confirmed', 'partially_dispatched');
  const lines = b.lines.filter((l: any) => l.qty > 0).map((l: any) => {
    const s = so.lines.find((x: any) => String(x._id) === l.soLine || String(x.item) === String(l.item));
    if (!s) throw bad('A dispatched item is not on the sales order');
    if (l.qty > r3(s.qty - s.dispatchedQty)) throw bad(`Only ${r3(s.qty - s.dispatchedQty)} left to dispatch on one of the lines`);
    return { soLine: String(s._id), item: s.item, qty: l.qty };
  });
  if (!lines.length) throw bad('Enter a quantity to dispatch');
  const c = await get(Customer, so.customer);
  return { ...b, customer: so.customer, warehouse: so.warehouse, lines, deliveryAddress: b.deliveryAddress || [c.address?.line, c.address?.city, c.address?.district].filter(Boolean).join(', ') };
}
export async function createDispatch(b: any) {
  const [d] = await Dispatch.create([{ ...(await dispatchBody(b)), no: await nextNo('DC', b.date) }]);
  await audit('create', 'Dispatch', d); return d;
}
export const updateDispatchBody = (b: any, d: any) => dispatchBody({ ...b, salesOrder: d.salesOrder });

async function deduct(d: any, so: any, date: Date) {
  const src = { sourceType: 'Dispatch', sourceId: d._id, refNo: d.no, date };
  const gl: Line[] = []; let cost = 0;
  for (const l of d.lines) {
    const out = await issue({ ...src, item: l.item, warehouse: d.warehouse, qty: l.qty, type: 'sales_dispatch', fromReserved: true });
    l.lots = out.lots; l.cost = out.value; cost = r2(cost + out.value);
    const s = so.lines.id(l.soLine); s.reservedQty = r3(s.reservedQty - l.qty);
    gl.push({ code: cogsAcc(out.category), debit: out.value }, { code: inventoryAcc(out.category), credit: out.value });
  }
  const n = await (await import('../models/index.js')).JournalEntry.countDocuments({ sourceType: 'Dispatch', sourceId: d._id });
  await post({ ...src, event: `cogs-${n}`, narration: `Cost of goods dispatched on ${d.no}`, lines: gl });
  d.cost = cost; d.stockDeducted = true;
}
export async function sendDispatch(id: string) {
  const d = await get(Dispatch, id); need(d, 'draft');
  const so = await get(SalesOrder, d.salesOrder); need(so, 'confirmed', 'partially_dispatched');
  if (!d.vehicleNo) throw bad('Enter the vehicle number before dispatching');
  for (const l of d.lines) {
    const s = so.lines.id(l.soLine);
    if (l.qty > r3(s.qty - s.dispatchedQty)) throw bad(`Only ${r3(s.qty - s.dispatchedQty)} left to dispatch on one of the lines`);
    s.dispatchedQty = r3(s.dispatchedQty + l.qty);
  }
  d.stockPolicy = (await getSettings()).stock.deductionPolicy;
  if (d.stockPolicy === 'on_dispatch') await deduct(d, so, d.date);
  refresh(so); await so.save(); d.status = 'dispatched'; await d.save(); await audit('dispatch', 'Dispatch', d); return d;
}
export async function deliver(id: string, b: any) {
  const d = await get(Dispatch, id); need(d, 'dispatched');
  if (b.deliveredOn < d.date) throw bad('Delivery date cannot be before the dispatch date');
  if (!d.stockDeducted) { const so = await get(SalesOrder, d.salesOrder); await deduct(d, so, b.deliveredOn); await so.save(); }
  d.status = 'delivered'; d.deliveredOn = b.deliveredOn; d.receivedBy = b.receivedBy; await d.save(); await audit('deliver', 'Dispatch', d); return d;
}
export async function cancelDispatch(id: string, reason: string) {
  const d = await get(Dispatch, id); need(d, 'draft', 'dispatched');
  if (d.status === 'dispatched') {
    const so = await get(SalesOrder, d.salesOrder);
    const { sales } = await getSettings();
    for (const l of d.lines) {
      const s = so.lines.id(l.soLine);
      if (sales.invoicePolicy === 'dispatched' && s.invoicedQty > r3(s.dispatchedQty - l.qty)) throw conflict('These goods are already invoiced. Cancel the invoice first.');
      s.dispatchedQty = r3(s.dispatchedQty - l.qty);
      if (d.stockDeducted) { await restore({ sourceType: 'Dispatch', sourceId: d._id, refNo: d.no, date: today(), item: l.item, warehouse: d.warehouse, lots: l.lots, type: 'sales_dispatch_reversal', toReserved: true }); s.reservedQty = r3(s.reservedQty + l.qty); }
    }
    if (d.stockDeducted) await reverseSource('Dispatch', d._id, 'cogs-0', reason);
    refresh(so); await so.save();
  }
  d.status = 'cancelled'; d.remarks = reason; await d.save(); await audit('cancel', 'Dispatch', d, { summary: reason }); return d;
}

// ---- Invoices
async function invoiceBody(b: any) {
  const so = await get(SalesOrder, b.salesOrder); need(so, 'confirmed', 'partially_dispatched', 'dispatched');
  const c = await get(Customer, so.customer); const { sales } = await getSettings();
  const limit = (s: any) => r3((sales.invoicePolicy === 'dispatched' ? s.dispatchedQty : s.qty) - s.invoicedQty);
  const src = b.lines?.length ? b.lines : so.lines.map((s: any) => ({ soLine: String(s._id), qty: limit(s) }));
  const lines = src.filter((l: any) => l.qty > 0).map((l: any) => {
    const s = so.lines.find((x: any) => String(x._id) === l.soLine || String(x.item) === String(l.item));
    if (!s) throw bad('An invoiced item is not on the sales order');
    if (l.qty > limit(s)) throw bad(`Only ${limit(s)} can still be invoiced on one of the lines`);
    return { ...calcLine(l.qty, s.rate, s.discountPct, s.taxable, so.vatRate), item: s.item, soLine: String(s._id) };
  });
  if (!lines.length) throw bad(sales.invoicePolicy === 'dispatched' ? 'Nothing dispatched is waiting for an invoice' : 'This order is fully invoiced');
  const t = totalLines(lines, so.vatRate);
  return { date: b.date, dueDate: b.dueDate ?? addDays(b.date, c.creditDays), salesOrder: so._id, customer: c._id, buyerName: c.name, buyerPan: c.panNo, lines, ...t, balance: t.total };
}
let draftSeq = 0;
export async function createInvoice(b: any) {
  // A tax invoice number is issued only on posting, so discarded drafts leave no gap in the series.
  const [d] = await SalesInvoice.create([{ ...(await invoiceBody(b)), no: `DRAFT-${Date.now().toString(36).toUpperCase()}${(draftSeq++ % 1296).toString(36).toUpperCase()}` }]);
  await audit('create', 'SalesInvoice', d); return d;
}
export const updateInvoiceBody = (b: any, d: any) => invoiceBody({ ...b, salesOrder: d.salesOrder });
export async function postInvoice(id: string) {
  const d = await get(SalesInvoice, id); need(d, 'draft');
  await invoiceBody({ ...d.toObject(), salesOrder: d.salesOrder, lines: d.lines });
  const so = await get(SalesOrder, d.salesOrder);
  const gl: Line[] = [{ code: ACC.receivable, debit: d.total, partyType: 'customer', party: d.customer }, { code: ACC.vatPayable, credit: d.vatAmount }];
  for (const l of d.lines) {
    const it = await Item.findById(l.item).lean() as any;
    gl.push({ code: salesAcc(it.category), credit: l.amount });
    const s = so.lines.id(l.soLine); s.invoicedQty = r3(s.invoicedQty + l.qty);
  }
  await so.save();
  d.no = await nextNo('SI', d.date, 5);
  await post({ date: d.date, sourceType: 'SalesInvoice', sourceId: d._id, refNo: d.no, narration: `Sales invoice ${d.no} to ${d.buyerName}`, lines: gl });
  d.status = 'posted'; await d.save(); await audit('post', 'SalesInvoice', d);
  await notify({ title: `Invoice posted: ${d.no}`, message: `${d.buyerName} · NPR ${money(d.total)}`, severity: 'info', permission: 'payments:create', link: `/sales/invoices/${d._id}` });
  return d;
}
export async function cancelInvoice(id: string, reason: string) {
  const d = await get(SalesInvoice, id); need(d, 'posted');
  const so = await get(SalesOrder, d.salesOrder);
  for (const l of d.lines) { const s = so.lines.id(l.soLine); s.invoicedQty = r3(s.invoicedQty - l.qty); }
  await so.save();
  await reverseSource('SalesInvoice', d._id, 'post', reason);
  d.status = 'cancelled'; d.balance = 0; d.cancelReason = reason; await d.save(); await audit('cancel', 'SalesInvoice', d, { summary: reason }); return d;
}
export { settle };
