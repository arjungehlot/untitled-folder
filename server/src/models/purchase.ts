import { address } from './system.js';
import { define, num, ref, reqDate, reqStr, status, str, sub } from './base.js';

export const Supplier = define('Supplier', {
  code: { ...reqStr, unique: true }, name: reqStr, contactPerson: str, phone: str, email: str, address, panNo: str, vatRegistered: Boolean,
  category: status(['raw_material', 'packaging', 'services', 'machinery', 'other']), paymentTermsDays: num(), creditLimit: num(),
  bankName: str, bankAccount: str, tdsRate: num(), rating: num(), outstanding: num(), notes: str, isActive: { type: Boolean, default: true },
}, [[{ name: 1 }]]);
const line = {
  item: ref('Item', true), description: str, qty: num(), rate: num(), discountPct: num(), taxable: Boolean,
  gross: num(), discount: num(), amount: num(), vat: num(),
};
export const totals = { subTotal: num(), discountTotal: num(), taxableAmount: num(), nonTaxableAmount: num(), vatRate: num(), vatAmount: num(), total: num() };
export const PurchaseRequest = define('PurchaseRequest', {
  no: { ...reqStr, unique: true }, date: reqDate, requiredBy: Date, department: str, purpose: str,
  lines: [sub({ item: ref('Item', true), qty: num(), rate: num(), note: str })], total: num(),
  status: status(['draft', 'pending', 'approved', 'rejected', 'ordered', 'cancelled']), purchaseOrder: ref('PurchaseOrder'),
});
export const PurchaseOrder = define('PurchaseOrder', {
  no: { ...reqStr, unique: true }, date: reqDate, expectedDate: Date, supplier: ref('Supplier', true), warehouse: ref('Warehouse', true),
  purchaseRequest: ref('PurchaseRequest'), lines: [sub({ ...line, receivedQty: num() })], ...totals, terms: str,
  status: status(['draft', 'pending', 'approved', 'rejected', 'partially_received', 'received', 'closed', 'cancelled']),
}, [[{ supplier: 1, date: -1 }]]);
export const Grn = define('Grn', {
  no: { ...reqStr, unique: true }, date: reqDate, purchaseOrder: ref('PurchaseOrder', true), supplier: ref('Supplier', true), warehouse: ref('Warehouse', true),
  vehicleNo: str, challanNo: str, remarks: str,
  lines: [sub({
    poLine: str, item: ref('Item', true), receivedQty: num(), rejectedQty: num(), acceptedQty: num(), rate: num(), taxable: Boolean, value: num(),
    batchNo: str, moisturePct: Number, oilContentPct: Number, returnedQty: num(), returnedValue: num(), rejectReason: str,
  })],
  value: num(), status: status(['draft', 'pending', 'approved', 'rejected', 'cancelled']), invoiced: Boolean,
}, [[{ purchaseOrder: 1 }], [{ supplier: 1, date: -1 }]]);
export const PurchaseInvoice = define('PurchaseInvoice', {
  no: { ...reqStr, unique: true }, supplierInvoiceNo: reqStr, date: reqDate, dueDate: Date, supplier: ref('Supplier', true), grn: ref('Grn', true),
  lines: [sub({ ...line, grnLine: str, grnRate: num() })], ...totals, paid: num(), returned: num(), balance: num(),
  status: status(['draft', 'posted', 'partially_paid', 'paid', 'cancelled']),
}, [
  [{ supplier: 1, date: -1 }],
  [{ grn: 1 }, { unique: true, partialFilterExpression: { status: { $in: ['draft', 'posted', 'partially_paid', 'paid'] } } }],
  [{ supplier: 1, supplierInvoiceNo: 1 }, { unique: true, partialFilterExpression: { status: { $in: ['draft', 'posted', 'partially_paid', 'paid'] } } }],
]);
export const PurchaseReturn = define('PurchaseReturn', {
  no: { ...reqStr, unique: true }, date: reqDate, supplier: ref('Supplier', true), grn: ref('Grn', true), invoice: ref('PurchaseInvoice'),
  reason: reqStr, lines: [sub({ ...line, grnLine: str })], ...totals, status: status(['draft', 'posted']),
}, [[{ grn: 1 }]]);
export { line as tradeLine };
