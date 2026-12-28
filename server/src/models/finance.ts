import { Schema } from 'mongoose';
import { define, num, ref, reqDate, reqStr, status, str, sub } from './base.js';

export const Account = define('Account', {
  code: { ...reqStr, unique: true }, name: reqStr, type: status(['asset', 'liability', 'equity', 'income', 'expense']), group: str,
  isCash: Boolean, isBank: Boolean, isSystem: Boolean, isActive: { type: Boolean, default: true }, bankAccountNo: str, description: str,
});
export const JournalEntry = define('JournalEntry', {
  no: { ...reqStr, unique: true }, date: reqDate, fiscalYear: str, narration: str, refNo: { type: String, index: true },
  sourceType: { ...reqStr, index: true }, sourceId: Schema.Types.ObjectId, event: str,
  lines: [sub({ account: ref('Account', true), debit: num(), credit: num(), partyType: str, party: Schema.Types.ObjectId, memo: str }, false)],
  total: num(), status: status(['posted', 'reversed']), reversalOf: ref('JournalEntry'), reversedBy: ref('JournalEntry'),
}, [
  [{ date: -1 }], [{ 'lines.account': 1, date: 1 }], [{ 'lines.party': 1, date: 1 }],
  // The database itself refuses to post the same business event twice.
  [{ sourceType: 1, sourceId: 1, event: 1 }, { unique: true, partialFilterExpression: { sourceId: { $exists: true } } }],
]);
export const Payment = define('Payment', {
  no: { ...reqStr, unique: true }, kind: { ...reqStr, enum: ['supplier_payment', 'customer_receipt'], index: true }, date: reqDate,
  supplier: ref('Supplier'), customer: ref('Customer'), method: status(['cash', 'bank_transfer', 'cheque', 'digital_wallet']), account: ref('Account', true), reference: str,
  amount: num(), tdsAmount: num(), allocations: [sub({ invoice: Schema.Types.ObjectId, invoiceNo: str, amount: num() }, false)], unallocated: num(), notes: str,
  status: status(['draft', 'pending', 'posted', 'rejected', 'cancelled']),
}, [[{ supplier: 1, date: -1 }], [{ customer: 1, date: -1 }]]);
export const Expense = define('Expense', {
  no: { ...reqStr, unique: true }, date: reqDate, category: ref('Account', true), description: reqStr, payee: str, billNo: str, amount: num(), vatAmount: num(), tdsRate: num(), tdsAmount: num(),
  total: num(), paidFrom: ref('Account', true), status: status(['draft', 'pending', 'posted', 'rejected', 'cancelled']),
}, [[{ category: 1, date: -1 }]]);
