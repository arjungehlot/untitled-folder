import { Grn, Item, PurchaseInvoice, PurchaseOrder, PurchaseRequest, PurchaseReturn, Supplier } from '../models/index.js';
import { addDays, today } from '../utils/date.js';
import { bad, conflict, notFound } from '../utils/errors.js';
import { r2, r3, sum } from '../utils/num.js';
import { ACC, inventoryAcc, post, type Line } from './accounting.js';
import { cancelApproval, registerApproval, requestApproval } from './approvals.js';
import { audit, nextNo, notify } from './core.js';
import { issue, receive } from './inventory.js';
import { getSettings } from './settings.js';
import { calcLine, priceLines, totalLines } from './trade.js';

const get = async (M: any, id: any) => { const d = await M.findById(id); if (!d) throw notFound(); return d; };
export const need = (d: any, ...st: string[]) => { if (!st.includes(d.status)) throw conflict(`${d.no ?? d.batchNo} is ${d.status.replaceAll('_', ' ')}, so this action is not available`); };

// ---- Purchase requests
export async function prBody(b: any) {
  const lines = b.lines.map((l: any) => ({ ...l, rate: l.rate ?? 0 }));
  return { ...b, lines, total: r2(sum(lines, (l: any) => l.qty * l.rate)) };
}
export async function submitPR(id: string) {
  const d = await get(PurchaseRequest, id); need(d, 'draft', 'rejected');
  d.status = 'pending'; await d.save();
  await requestApproval({ docType: 'PurchaseRequest', doc: d, amount: d.total, title: d.purpose || `Purchase request from ${d.department || 'factory'}` });
  return d;
}
registerApproval('PurchaseRequest', {
  permission: 'purchases:approve', link: '/purchase/requests',
  approve: (id) => PurchaseRequest.updateOne({ _id: id }, { status: 'approved' }), reject: (id) => PurchaseRequest.updateOne({ _id: id }, { status: 'rejected' }),
});
export async function convertPR(id: string, b: any) {
  const d = await get(PurchaseRequest, id); need(d, 'approved');
  const po = await createPO({ date: today(), supplier: b.supplier, warehouse: b.warehouse, purchaseRequest: d._id, lines: d.lines.map((l: any) => ({ item: l.item, qty: l.qty, rate: l.rate || undefined })) });
  d.status = 'ordered'; d.purchaseOrder = po._id; await d.save();
  return po;
}

// ---- Purchase orders
async function poBody(b: any) {
  const s = await Supplier.findById(b.supplier);
  if (!s) throw notFound('Supplier not found');
  if (!s.isActive) throw bad(`${s.name} is inactive`);
  return { ...b, ...(await priceLines(b.lines, { side: 'purchase' })) };
}
export async function createPO(b: any) {
  const [d] = await PurchaseOrder.create([{ ...(await poBody(b)), no: await nextNo('PO', b.date) }]);
  await audit('create', 'PurchaseOrder', d);
  return d;
}
export const updatePOBody = poBody;
export async function submitPO(id: string) {
  const d = await get(PurchaseOrder, id); need(d, 'draft', 'rejected');
  const { approval } = await getSettings();
  const s = await Supplier.findById(d.supplier).lean() as any;
  if (d.total > approval.purchaseOrderAbove) {
    d.status = 'pending'; await d.save();
    await requestApproval({ docType: 'PurchaseOrder', doc: d, amount: d.total, title: `Purchase order to ${s.name}` });
  } else { d.status = 'approved'; await d.save(); await audit('approve', 'PurchaseOrder', d, { summary: 'Within the auto-approval limit' }); }
  return d;
}
registerApproval('PurchaseOrder', {
  permission: 'purchases:approve', link: '/purchase/orders',
  approve: (id) => PurchaseOrder.updateOne({ _id: id }, { status: 'approved' }), reject: (id) => PurchaseOrder.updateOne({ _id: id }, { status: 'rejected' }),
});
export async function cancelPO(id: string) {
  const d = await get(PurchaseOrder, id); need(d, 'draft', 'pending', 'approved', 'rejected');
  if (await Grn.exists({ purchaseOrder: d._id, status: { $in: ['draft', 'pending', 'approved'] } })) throw conflict('This order already has a goods receipt');
  d.status = 'cancelled'; await d.save(); await cancelApproval(d._id); await audit('cancel', 'PurchaseOrder', d);
  return d;
}
export async function closePO(id: string) {
  const d = await get(PurchaseOrder, id); need(d, 'partially_received', 'received');
  d.status = 'closed'; await d.save(); await audit('close', 'PurchaseOrder', d);
  return d;
}

// ---- Goods receipt
async function grnBody(b: any, no: string) {
  const po = await get(PurchaseOrder, b.purchaseOrder);
  need(po, 'approved', 'partially_received');
  const items = await Item.find({ _id: { $in: po.lines.map((l: any) => l.item) } }).lean() as any[];
  const lines = b.lines.filter((l: any) => l.receivedQty > 0).map((l: any, i: number) => {
    const pl = po.lines.find((x: any) => String(x._id) === l.poLine || String(x.item) === String(l.item));
    if (!pl) throw bad('A received item is not on the purchase order');
    const rejectedQty = l.rejectedQty ?? 0;
    if (rejectedQty > l.receivedQty) throw bad('Rejected quantity cannot exceed received quantity');
    if (rejectedQty > 0 && !l.rejectReason) throw bad('Give a reason for the rejected quantity');
    const acceptedQty = r3(l.receivedQty - rejectedQty);
    const it = items.find((x) => String(x._id) === String(pl.item));
    if (it.uom === 'PCS' && !Number.isInteger(acceptedQty)) throw bad(`${it.name} is counted in whole pieces`);
    const net = pl.rate * (1 - pl.discountPct / 100);
    return { poLine: String(pl._id), item: pl.item, receivedQty: l.receivedQty, rejectedQty, acceptedQty, rate: net, taxable: pl.taxable, value: r2(acceptedQty * net),
      batchNo: l.batchNo || `${no}-${String.fromCharCode(65 + i)}`, moisturePct: l.moisturePct, oilContentPct: l.oilContentPct, rejectReason: l.rejectReason };
  });
  if (!lines.length) throw bad('Enter the quantity received for at least one item');
  return { ...b, supplier: po.supplier, warehouse: b.warehouse ?? po.warehouse, lines, value: r2(sum(lines, (l: any) => l.value)) };
}
export async function createGRN(b: any) {
  const no = await nextNo('GRN', b.date);
  const [d] = await Grn.create([{ ...(await grnBody(b, no)), no }]);
  await audit('create', 'Grn', d);
  return d;
}
export const updateGRNBody = (b: any, d: any) => grnBody({ ...b, purchaseOrder: d.purchaseOrder }, d.no);
export async function submitGRN(id: string) {
  const d = await get(Grn, id); need(d, 'draft', 'rejected');
  await checkReceipt(d);
  d.status = 'pending'; await d.save();
  const s = await Supplier.findById(d.supplier).lean() as any;
  await requestApproval({ docType: 'Grn', doc: d, amount: d.value, title: `Goods receipt from ${s.name}` });
  return d;
}
async function checkReceipt(d: any) {
  const po = await get(PurchaseOrder, d.purchaseOrder);
  need(po, 'approved', 'partially_received');
  const { stock } = await getSettings();
  for (const l of d.lines) {
    const pl = po.lines.id(l.poLine);
    if (r3(pl.receivedQty + l.acceptedQty) > r3(pl.qty * (1 + stock.overReceiptTolerancePct / 100))) {
      const it = await Item.findById(l.item).lean() as any;
      throw bad(`${it.name}: receiving ${l.acceptedQty} would exceed the ordered ${pl.qty} (already received ${pl.receivedQty}, tolerance ${stock.overReceiptTolerancePct}%)`);
    }
  }
  return po;
}
export async function approveGRN(id: any) {
  const d = await get(Grn, id); need(d, 'pending');
  const po = await checkReceipt(d);
  const src = { sourceType: 'Grn', sourceId: d._id, refNo: d.no, date: d.date };
  const byAcc: Line[] = [];
  for (const l of d.lines) {
    if (!(l.acceptedQty > 0)) continue;
    const it = await Item.findById(l.item).lean() as any;
    await receive({ ...src, item: l.item, warehouse: d.warehouse, qty: l.acceptedQty, value: l.value, batchNo: l.batchNo, type: 'purchase_receipt',
      expiryDate: it.shelfLifeDays && it.category !== 'raw_material' ? addDays(d.date, it.shelfLifeDays) : undefined });
    byAcc.push({ code: inventoryAcc(it.category), debit: l.value });
    const pl = po.lines.id(l.poLine); pl.receivedQty = r3(pl.receivedQty + l.acceptedQty);
  }
  await post({ ...src, narration: `Goods received ${d.no} against ${po.no}`, lines: [...byAcc, { code: ACC.grni, credit: d.value }] });
  po.status = po.lines.every((l: any) => l.receivedQty >= l.qty - 0.001) ? 'received' : 'partially_received';
  await po.save();
  d.status = 'approved'; await d.save();
  await notify({ title: `Stock received: ${d.no}`, message: 'Raw material stock has been updated.', severity: 'success', permission: 'inventory:view', link: `/purchase/grns/${d._id}` });
  return d;
}
registerApproval('Grn', { permission: 'grn:approve', link: '/purchase/grns', approve: approveGRN, reject: (id) => Grn.updateOne({ _id: id }, { status: 'rejected' }) });

// ---- Purchase invoices
async function pinvBody(b: any) {
  const g = await get(Grn, b.grn); need(g, 'approved');
  const s = await Supplier.findById(g.supplier).lean() as any;
  const { tax } = await getSettings();
  const vatRate = tax.vatRate;
  const lines = g.lines.filter((l: any) => l.acceptedQty - l.returnedQty > 0).map((l: any) => {
    const o = b.lines?.find((x: any) => x.grnLine === String(l._id) || String(x.item) === String(l.item));
    return { ...calcLine(r3(l.acceptedQty - l.returnedQty), o?.rate ?? l.rate, 0, o?.taxable ?? l.taxable, vatRate), item: l.item, grnLine: String(l._id), grnRate: l.rate };
  });
  if (!lines.length) throw bad('Everything on this goods receipt was returned');
  const t = totalLines(lines, vatRate);
  return { supplierInvoiceNo: b.supplierInvoiceNo, date: b.date, grn: g._id, supplier: g.supplier, dueDate: b.dueDate ?? addDays(b.date, s.paymentTermsDays), lines, ...t, balance: t.total };
}
export async function createPurchaseInvoice(b: any) {
  const [d] = await PurchaseInvoice.create([{ ...(await pinvBody(b)), no: await nextNo('PI', b.date) }]);
  await audit('create', 'PurchaseInvoice', d);
  return d;
}
export const updatePinvBody = (b: any, d: any) => pinvBody({ ...b, grn: d.grn });
export async function postPurchaseInvoice(id: string) {
  const d = await get(PurchaseInvoice, id); need(d, 'draft');
  const g = await get(Grn, d.grn);
  const fresh = await pinvBody({ ...d.toObject(), lines: d.lines });
  if (fresh.total !== d.total) throw conflict('Goods were returned after this invoice was drafted. Open it, save it again, then post.');
  const cleared = r2(sum(g.lines as any[], (l) => l.value - l.returnedValue));
  const net = r2(d.taxableAmount + d.nonTaxableAmount);
  await post({ date: d.date, sourceType: 'PurchaseInvoice', sourceId: d._id, refNo: d.no, narration: `Purchase invoice ${d.supplierInvoiceNo} (${d.no})`, lines: [
    { code: ACC.grni, debit: cleared }, { code: ACC.priceVariance, debit: r2(net - cleared) }, { code: ACC.vatReceivable, debit: d.vatAmount },
    { code: ACC.payable, credit: d.total, partyType: 'supplier', party: d.supplier },
  ] });
  g.invoiced = true; await g.save();
  d.status = 'posted'; await d.save();
  await audit('post', 'PurchaseInvoice', d);
  return d;
}

// ---- Purchase returns
async function returnBody(b: any) {
  const g = await get(Grn, b.grn); need(g, 'approved');
  const inv = await PurchaseInvoice.findOne({ grn: g._id, status: { $in: ['posted', 'partially_paid', 'paid'] } });
  const lines = b.lines.filter((l: any) => l.qty > 0).map((l: any) => {
    const gl = g.lines.find((x: any) => String(x._id) === l.grnLine || String(x.item) === String(l.item));
    if (!gl) throw bad('A returned item is not on this goods receipt');
    if (l.qty > r3(gl.acceptedQty - gl.returnedQty)) throw bad(`Only ${r3(gl.acceptedQty - gl.returnedQty)} can still be returned for a line`);
    const il = inv?.lines.find((x: any) => x.grnLine === String(gl._id));
    return { ...calcLine(l.qty, il?.rate ?? gl.rate, 0, il?.taxable ?? gl.taxable, inv?.vatRate ?? 0), item: gl.item, grnLine: String(gl._id) };
  });
  if (!lines.length) throw bad('Enter a quantity to return');
  return { date: b.date, reason: b.reason, grn: g._id, supplier: g.supplier, invoice: inv?._id, lines, ...totalLines(lines, inv?.vatRate ?? 0) };
}
export async function createReturn(b: any) {
  const [d] = await PurchaseReturn.create([{ ...(await returnBody(b)), no: await nextNo('PRT', b.date) }]);
  await audit('create', 'PurchaseReturn', d);
  return d;
}
export const updateReturnBody = (b: any, d: any) => returnBody({ ...b, grn: d.grn });
export async function postReturn(id: string) {
  const d = await get(PurchaseReturn, id); need(d, 'draft');
  Object.assign(d, await returnBody({ ...d.toObject(), lines: d.lines }));
  const g = await get(Grn, d.grn);
  const src = { sourceType: 'PurchaseReturn', sourceId: d._id, refNo: d.no, date: d.date };
  const lines: Line[] = []; let cost = 0;
  for (const l of d.lines) {
    // Returned goods leave from the exact lot that this supplier delivered.
    const out = await issue({ ...src, item: l.item, warehouse: g.warehouse, qty: l.qty, sourceLayerOf: g._id, includeHeld: true, allowExpired: true, type: 'purchase_return' });
    lines.push({ code: inventoryAcc(out.category), credit: out.value }); cost = r2(cost + out.value);
    const gl = g.lines.id(l.grnLine); gl.returnedQty = r3(gl.returnedQty + l.qty);
    if (!d.invoice) gl.returnedValue = r2(gl.returnedValue + out.value);
  }
  await g.save();
  if (d.invoice) {
    const inv = await get(PurchaseInvoice, d.invoice);
    lines.push({ code: ACC.payable, debit: d.total, partyType: 'supplier', party: d.supplier }, { code: ACC.vatReceivable, credit: d.vatAmount }, { code: ACC.priceVariance, debit: r2(cost - (d.total - d.vatAmount)) });
    inv.returned = r2(inv.returned + d.total); settle(inv, 'paid'); await inv.save();
  } else lines.push({ code: ACC.grni, debit: cost });
  await post({ ...src, narration: `Purchase return ${d.no} against ${g.no}`, lines });
  d.status = 'posted'; await d.save();
  await audit('post', 'PurchaseReturn', d);
  return d;
}
/** Recomputes balance and status for a purchase or sales invoice. */
export function settle(inv: any, field: 'paid' | 'received') {
  inv.balance = Math.max(0, r2(inv.total - inv[field] - (inv.returned ?? 0)));
  inv.status = inv.balance === 0 ? 'paid' : inv[field] > 0 || inv.returned > 0 ? 'partially_paid' : 'posted';
}
