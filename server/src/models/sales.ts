import { address } from './system.js';
import { lotSchema } from './inventory.js';
import { totals, tradeLine } from './purchase.js';
import { define, num, ref, reqDate, reqStr, status, str, sub } from './base.js';

export const Customer = define('Customer', {
  code: { ...reqStr, unique: true }, name: reqStr, type: status(['distributor', 'wholesaler', 'retailer', 'institution', 'individual']), contactPerson: str,
  phone: str, email: str, address, panNo: str, creditLimit: num(), creditDays: num(), outstanding: num(), notes: str, isActive: { type: Boolean, default: true },
}, [[{ name: 1 }]]);
export const Quotation = define('Quotation', {
  no: { ...reqStr, unique: true }, date: reqDate, validUntil: Date, customer: ref('Customer', true), lines: [sub(tradeLine)], ...totals, terms: str,
  status: status(['draft', 'sent', 'accepted', 'rejected', 'converted']), salesOrder: ref('SalesOrder'),
}, [[{ customer: 1, date: -1 }]]);
export const SalesOrder = define('SalesOrder', {
  no: { ...reqStr, unique: true }, date: reqDate, deliveryDate: Date, customer: ref('Customer', true), warehouse: ref('Warehouse', true), quotation: ref('Quotation'),
  lines: [sub({ ...tradeLine, reservedQty: num(), dispatchedQty: num(), invoicedQty: num() })], ...totals, terms: str, approvalReasons: [String],
  status: status(['draft', 'pending', 'confirmed', 'rejected', 'partially_dispatched', 'dispatched', 'closed', 'cancelled']),
}, [[{ customer: 1, date: -1 }]]);
export const Dispatch = define('Dispatch', {
  no: { ...reqStr, unique: true }, date: reqDate, salesOrder: ref('SalesOrder', true), customer: ref('Customer', true), warehouse: ref('Warehouse', true),
  vehicleNo: str, driverName: str, driverPhone: str, deliveryAddress: str, remarks: str, receivedBy: str, deliveredOn: Date,
  lines: [sub({ soLine: str, item: ref('Item', true), qty: num(), cost: num(), lots: [lotSchema] })],
  stockPolicy: str, stockDeducted: Boolean, cost: num(), status: status(['draft', 'dispatched', 'delivered', 'cancelled']),
}, [[{ salesOrder: 1 }]]);
export const SalesInvoice = define('SalesInvoice', {
  no: { ...reqStr, unique: true }, date: reqDate, dueDate: Date, salesOrder: ref('SalesOrder', true), customer: ref('Customer', true),
  buyerName: str, buyerPan: str, lines: [sub({ ...tradeLine, soLine: str })], ...totals, received: num(), balance: num(), cancelReason: str, printCount: num(),
  status: status(['draft', 'posted', 'partially_paid', 'paid', 'cancelled']),
}, [[{ customer: 1, date: -1 }], [{ salesOrder: 1 }]]);
