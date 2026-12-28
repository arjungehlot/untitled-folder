import { Item, StockAdjustment, StockLayer, StockLevel, StockMovement, StockTransfer } from '../models/index.js';
import { today } from '../utils/date.js';
import { bad, conflict, notFound } from '../utils/errors.js';
import { r2, r3, r4, sum } from '../utils/num.js';
import { ACC, inventoryAcc, post } from './accounting.js';
import { registerApproval, requestApproval } from './approvals.js';
import { audit, nextNo, notify } from './core.js';
import { getSettings } from './settings.js';

const EPS = 0.0005;
export interface Source { sourceType: string; sourceId: any; refNo: string; date: Date }
export interface Lot { layer: any; batchNo: string; qty: number; value: number; expiryDate?: Date }

const free = (l: any) => r3((l?.onHand ?? 0) - (l?.reserved ?? 0) - (l?.held ?? 0));

/** Writing the level row on every movement makes concurrent transactions on the same stock conflict and retry. */
async function bump(item: any, warehouse: any, d: { onHand?: number; reserved?: number; held?: number }) {
  const l = await StockLevel.findOneAndUpdate({ item, warehouse }, { $inc: { onHand: d.onHand ?? 0, reserved: d.reserved ?? 0, held: d.held ?? 0 } }, { upsert: true, returnDocument: 'after', setDefaultsOnInsert: false });
  l.onHand = r3(l.onHand); l.reserved = r3(l.reserved); l.held = r3(l.held);
  if (l.onHand < 0 || l.reserved < 0 || l.held < 0) throw conflict('Stock cannot go negative');
  await l.save();
  return l;
}

export async function receive(p: Source & { item: any; warehouse: any; qty: number; value: number; batchNo: string; type: string; qcStatus?: string; expiryDate?: Date; receivedAt?: Date; note?: string }) {
  const qty = r3(p.qty);
  if (!(qty > 0)) throw bad('Quantity must be greater than zero');
  const item = await Item.findById(p.item).lean() as any;
  if (!item) throw notFound('Item not found');
  const value = r2(p.value);
  const [layer] = await StockLayer.create([{
    item: item._id, warehouse: p.warehouse, batchNo: p.batchNo, receivedAt: p.receivedAt ?? p.date, expiryDate: p.expiryDate, qtyIn: qty, qtyRemaining: qty,
    valueIn: value, valueRemaining: value, unitCost: r4(value / qty), qcStatus: p.qcStatus ?? 'released', sourceType: p.sourceType, sourceId: p.sourceId, refNo: p.refNo,
  }]);
  const level = await bump(item._id, p.warehouse, { onHand: qty, held: layer.qcStatus === 'released' ? 0 : qty });
  await StockMovement.create([{
    date: p.date, item: item._id, category: item.category, warehouse: p.warehouse, batchNo: p.batchNo, type: p.type, qty, value, unitCost: r4(value / qty),
    balance: level.onHand, layer: layer._id, sourceType: p.sourceType, sourceId: p.sourceId, refNo: p.refNo, note: p.note,
  }]);
  return layer;
}

/** Issues stock oldest layer first and returns the exact FIFO value taken. */
export async function issue(p: Source & { item: any; warehouse: any; qty: number; type: string; batchNo?: string; sourceLayerOf?: any; fromReserved?: boolean; includeHeld?: boolean; allowExpired?: boolean; note?: string }) {
  const qty = r3(p.qty);
  if (!(qty > 0)) throw bad('Quantity must be greater than zero');
  const item = await Item.findById(p.item).lean() as any;
  if (!item) throw notFound('Item not found');
  const level = await StockLevel.findOne({ item: p.item, warehouse: p.warehouse });
  const usable = r3((p.fromReserved ? (level?.onHand ?? 0) - (level?.held ?? 0) : free(level)) + (p.includeHeld ? (level?.held ?? 0) : 0));
  if (usable + EPS < qty) throw bad(`Not enough ${item.name}: ${Math.max(0, usable)} ${item.uom} available, ${qty} needed`);
  const q: any = { item: p.item, warehouse: p.warehouse, qtyRemaining: { $gt: 0 } };
  if (!p.includeHeld) q.qcStatus = 'released';
  if (p.batchNo) q.batchNo = p.batchNo;
  if (p.sourceLayerOf) q.sourceId = p.sourceLayerOf;
  if (!p.allowExpired) q.$or = [{ expiryDate: null }, { expiryDate: { $gte: today() } }];
  const layers = await StockLayer.find(q).sort({ receivedAt: 1, _id: 1 });
  let need = qty; let held = 0;
  const lots: Lot[] = [];
  for (const l of layers) {
    if (need <= 0) break;
    const take = r3(Math.min(need, l.qtyRemaining));
    const all = Math.abs(take - l.qtyRemaining) < EPS;
    const value = all ? l.valueRemaining : r2((l.valueRemaining * take) / l.qtyRemaining);
    l.qtyRemaining = all ? 0 : r3(l.qtyRemaining - take);
    l.valueRemaining = r2(l.valueRemaining - value);
    if (l.qcStatus !== 'released') held += take;
    await l.save();
    lots.push({ layer: l._id, batchNo: l.batchNo, qty: take, value, expiryDate: l.expiryDate });
    need = r3(need - take);
  }
  if (need > EPS) throw bad(`Not enough usable ${item.name}${p.batchNo ? ` in batch ${p.batchNo}` : ''}: short by ${need} ${item.uom} (held or expired lots are excluded)`);
  let bal = (level?.onHand ?? 0);
  for (const l of lots) {
    bal = r3(bal - l.qty);
    await StockMovement.create([{
      date: p.date, item: item._id, category: item.category, warehouse: p.warehouse, batchNo: l.batchNo, type: p.type, qty: -l.qty, value: -l.value,
      unitCost: r4(l.value / l.qty), balance: bal, layer: l.layer, sourceType: p.sourceType, sourceId: p.sourceId, refNo: p.refNo, note: p.note,
    }]);
  }
  const after = await bump(p.item, p.warehouse, { onHand: -qty, reserved: p.fromReserved ? -qty : 0, held: -r3(held) });
  await checkLow(item, after);
  return { value: r2(sum(lots, (l) => l.value)), lots, category: item.category as string };
}

/** Puts previously issued lots back into the layers they came from, at the same value. */
export async function restore(p: Source & { item: any; warehouse: any; lots: any[]; type: string; toReserved?: boolean }) {
  const item = await Item.findById(p.item).lean() as any;
  for (const l of p.lots) {
    const layer = await StockLayer.findById(l.layer);
    layer.qtyRemaining = r3(layer.qtyRemaining + l.qty);
    layer.valueRemaining = r2(layer.valueRemaining + l.value);
    await layer.save();
    const level = await bump(p.item, p.warehouse, { onHand: l.qty, reserved: p.toReserved ? l.qty : 0, held: layer.qcStatus === 'released' ? 0 : l.qty });
    await StockMovement.create([{
      date: p.date, item: item._id, category: item.category, warehouse: p.warehouse, batchNo: l.batchNo, type: p.type, qty: l.qty, value: l.value, unitCost: r4(l.value / l.qty),
      balance: level.onHand, layer: l.layer, sourceType: p.sourceType, sourceId: p.sourceId, refNo: p.refNo,
    }]);
  }
}

export async function reserve(item: any, warehouse: any, qty: number) {
  const [l, it] = [await StockLevel.findOne({ item, warehouse }), await Item.findById(item).lean() as any];
  if (free(l) + EPS < qty) throw bad(`Cannot reserve ${qty} ${it.uom} of ${it.name}: only ${Math.max(0, free(l))} available`);
  await bump(item, warehouse, { reserved: r3(qty) });
}
export const release = (item: any, warehouse: any, qty: number) => (qty > 0 ? bump(item, warehouse, { reserved: -r3(qty) }) : Promise.resolve());

/** QC decision: pending or rejected layers stay on hand but cannot be used. */
export async function setLayerQc(sourceId: any, item: any, to: 'released' | 'rejected') {
  const layers = await StockLayer.find({ sourceId, ...(item ? { item } : {}) });
  for (const l of layers) {
    if (l.qcStatus === to) continue;
    const wasHeld = l.qcStatus !== 'released';
    const nowHeld = to !== 'released';
    if (l.qtyRemaining > 0 && wasHeld !== nowHeld) {
      const lv = await bump(l.item, l.warehouse, { held: nowHeld ? l.qtyRemaining : -l.qtyRemaining });
      if (nowHeld && free(lv) < 0) throw conflict('This stock is already reserved for sales orders. Release those reservations before rejecting it.');
    }
    l.qcStatus = to;
    await l.save();
  }
  return layers.length;
}

async function checkLow(item: any, level: any) {
  if (!item.reorderLevel) return;
  const [t] = await StockLevel.aggregate([{ $match: { item: item._id } }, { $group: { _id: null, q: { $sum: '$onHand' } } }]);
  const q = r3(t?.q ?? level.onHand);
  if (q <= item.reorderLevel) await notify({ title: `Low stock: ${item.name}`, message: `${q} ${item.uom} left. Reorder level is ${item.reorderLevel}.`, severity: 'warning', permission: 'inventory:view', link: '/inventory/items', dedupeKey: `low:${item._id}` });
}

// ---- Adjustments and transfers
async function postAdjustment(a: any) {
  const src = { sourceType: 'StockAdjustment', sourceId: a._id, refNo: a.no, date: a.date };
  const item = await Item.findById(a.item).lean() as any;
  let value: number;
  if (a.direction === 'increase') {
    value = r2(a.qty * a.unitCost);
    await receive({ ...src, item: a.item, warehouse: a.warehouse, qty: a.qty, value, batchNo: a.batchNo || a.no, type: 'adjustment_in', note: a.reason });
  } else {
    value = (await issue({ ...src, item: a.item, warehouse: a.warehouse, qty: a.qty, batchNo: a.batchNo || undefined, includeHeld: a.includeHeld, allowExpired: true, type: 'adjustment_out', note: a.reason })).value;
  }
  const inc = a.direction === 'increase';
  await post({ ...src, narration: `Stock adjustment ${a.no}: ${a.reason}`, lines: [
    { code: inventoryAcc(item.category), [inc ? 'debit' : 'credit']: value }, { code: ACC.stockAdjustment, [inc ? 'credit' : 'debit']: value },
  ] });
  a.value = value; a.status = 'posted';
  await a.save();
  await audit('post', 'StockAdjustment', a);
}
export async function submitAdjustment(id: string) {
  const a = await StockAdjustment.findById(id).populate('item', 'name uom');
  if (!a) throw notFound();
  if (!['draft', 'rejected'].includes(a.status)) throw conflict(`${a.no} is already ${a.status}`);
  const itemName = a.item.name; a.depopulate('item');
  let est = r2(a.qty * a.unitCost);
  if (a.direction === 'decrease') {
    const ls = await StockLayer.find({ item: a.item, warehouse: a.warehouse, qtyRemaining: { $gt: 0 } }).lean() as any[];
    const q = sum(ls, (l) => l.qtyRemaining);
    est = q ? r2((sum(ls, (l) => l.valueRemaining) / q) * a.qty) : 0;
  }
  const { approval } = await getSettings();
  if (est > approval.adjustmentAbove) {
    a.status = 'pending'; a.value = est; await a.save();
    await requestApproval({ docType: 'StockAdjustment', doc: a, amount: est, title: `${a.direction === 'increase' ? 'Increase' : 'Decrease'} ${itemName} by ${a.qty}`, reason: a.reason });
  } else await postAdjustment(a);
  return a;
}
registerApproval('StockAdjustment', {
  permission: 'inventory:approve', link: '/inventory/adjustments',
  approve: async (id) => postAdjustment(await StockAdjustment.findById(id)),
  reject: async (id) => { await StockAdjustment.updateOne({ _id: id }, { status: 'rejected' }); },
});

export async function postTransfer(id: string) {
  const t = await StockTransfer.findById(id);
  if (!t) throw notFound();
  if (t.status !== 'draft') throw conflict(`${t.no} is already posted`);
  if (String(t.fromWarehouse) === String(t.toWarehouse)) throw bad('Choose two different warehouses');
  const src = { sourceType: 'StockTransfer', sourceId: t._id, refNo: t.no, date: t.date };
  const out = await issue({ ...src, item: t.item, warehouse: t.fromWarehouse, qty: t.qty, batchNo: t.batchNo || undefined, type: 'transfer_out' });
  for (const l of out.lots) {
    const from = await StockLayer.findById(l.layer).lean() as any;
    // Keep the original receipt date so FIFO order survives the move.
    await receive({ ...src, item: t.item, warehouse: t.toWarehouse, qty: l.qty, value: l.value, batchNo: l.batchNo, expiryDate: from.expiryDate, receivedAt: from.receivedAt, type: 'transfer_in' });
  }
  t.value = out.value; t.status = 'posted';
  await t.save();
  await audit('post', 'StockTransfer', t);
  return t;
}
export async function createAdjustment(b: any) {
  if (b.direction === 'increase' && !(b.unitCost > 0)) throw bad('Enter the unit cost for a stock increase');
  const [a] = await StockAdjustment.create([{ ...b, no: await nextNo('ADJ', b.date) }]);
  await audit('create', 'StockAdjustment', a);
  return a;
}
