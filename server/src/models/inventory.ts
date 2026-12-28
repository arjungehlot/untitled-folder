import { Schema } from 'mongoose';
import { define, num, ref, reqDate, reqStr, status, str, sub } from './base.js';

export const ITEM_CATEGORIES = ['raw_material', 'packaging', 'bulk_oil', 'cake', 'finished'];
export const Warehouse = define('Warehouse', { code: { ...reqStr, unique: true }, name: reqStr, location: str, isActive: { type: Boolean, default: true } });
export const Item = define('Item', {
  code: { ...reqStr, unique: true, uppercase: true }, name: reqStr, category: status(ITEM_CATEGORIES), uom: { ...reqStr, enum: ['KG', 'LTR', 'PCS', 'SET'] },
  hsCode: str, purchaseRate: num(), sellingPrice: num(), taxable: { type: Boolean, default: true },
  reorderLevel: num(), reorderQty: num(), shelfLifeDays: num(), description: str, isActive: { type: Boolean, default: true },
}, [[{ name: 1 }]]);
/** Quantity cache per item and warehouse. available = onHand - reserved - held */
export const StockLevel = define('StockLevel', {
  item: ref('Item', true), warehouse: ref('Warehouse', true), onHand: num(), reserved: num(), held: num(),
}, [[{ item: 1, warehouse: 1 }, { unique: true }]]);
/** One FIFO cost layer per receipt. */
export const StockLayer = define('StockLayer', {
  item: ref('Item', true), warehouse: ref('Warehouse', true), batchNo: { ...reqStr, index: true }, receivedAt: reqDate, expiryDate: Date,
  qtyIn: num(), qtyRemaining: num(), valueIn: num(), valueRemaining: num(), unitCost: num(),
  qcStatus: status(['released', 'pending', 'rejected']), sourceType: reqStr, sourceId: Schema.Types.ObjectId, refNo: str,
}, [[{ item: 1, warehouse: 1, receivedAt: 1, _id: 1 }], [{ sourceId: 1 }]]);
export const StockMovement = define('StockMovement', {
  date: reqDate, item: ref('Item', true), category: { type: String, index: true }, warehouse: ref('Warehouse', true), batchNo: { type: String, index: true },
  type: { ...reqStr, index: true }, qty: num(), value: num(), unitCost: num(), balance: num(), layer: ref('StockLayer'),
  sourceType: reqStr, sourceId: Schema.Types.ObjectId, refNo: { type: String, index: true }, note: str,
}, [[{ item: 1, date: -1 }], [{ sourceId: 1 }], [{ date: -1 }]]);
export const StockAdjustment = define('StockAdjustment', {
  no: { ...reqStr, unique: true }, date: reqDate, item: ref('Item', true), warehouse: ref('Warehouse', true),
  direction: status(['decrease', 'increase']), qty: num(), unitCost: num(), batchNo: str, reason: reqStr, includeHeld: Boolean, value: num(),
  status: status(['draft', 'pending', 'posted', 'rejected']),
});
export const StockTransfer = define('StockTransfer', {
  no: { ...reqStr, unique: true }, date: reqDate, item: ref('Item', true), fromWarehouse: ref('Warehouse', true), toWarehouse: ref('Warehouse', true),
  qty: num(), batchNo: str, note: str, value: num(), status: status(['draft', 'posted']),
});
export const lotSchema = sub({ layer: ref('StockLayer'), batchNo: str, qty: num(), value: num() }, false);
