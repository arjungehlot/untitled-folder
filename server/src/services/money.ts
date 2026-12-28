import { Account, Attendance, Customer, Employee, Expense, LeaveRequest, Payment, PayrollRun, PurchaseInvoice, SalesInvoice, Supplier } from '../models/index.js';
import { addDays, dayUtc } from '../utils/date.js';
import { bad, conflict, notFound } from '../utils/errors.js';
import { money, r2, sum } from '../utils/num.js';
import { ACC, assertMoneyAccount, post, reverseSource } from './accounting.js';
import { cancelApproval, registerApproval, requestApproval } from './approvals.js';
import { audit, nextNo } from './core.js';
import { need, settle } from './purchase.js';
import { getSettings } from './settings.js';

const get = async (M: any, id: any) => { const d = await M.findById(id); if (!d) throw notFound(); return d; };

// ---- Supplier payments and customer receipts
const side = (kind: string) => (kind === 'supplier_payment'
  ? { M: PurchaseInvoice as any, Party: Supplier as any, party: 'supplier' as const, field: 'paid' as const, prefix: 'PV' }
  : { M: SalesInvoice as any, Party: Customer as any, party: 'customer' as const, field: 'received' as const, prefix: 'RV' });

async function paymentBody(b: any) {
  const s = side(b.kind); const party = b[s.party];
  if (!party) throw bad(`Choose a ${s.party}`);
  await get(s.Party, party);
  await assertMoneyAccount(b.account);
  if (b.method !== 'cash' && !b.reference) throw bad('Enter the cheque or transaction reference');
  const settles = r2(b.amount + (b.tdsAmount ?? 0));
  let allocations: any[] = [];
  const chosen = (b.allocations ?? []).filter((x: any) => x.amount > 0);
  if (chosen.length) {
    for (const a of chosen) {
      const inv = await get(s.M, a.invoice);
      if (String(inv[s.party]) !== String(party)) throw bad(`${inv.no} belongs to someone else`);
      if (a.amount > inv.balance) throw bad(`${inv.no} has only NPR ${money(inv.balance)} outstanding`);
      allocations.push({ invoice: inv._id, invoiceNo: inv.no, amount: r2(a.amount) });
    }
  } else {
    // Oldest due invoice first.
    let left = settles;
    for (const inv of await s.M.find({ [s.party]: party, status: { $in: ['posted', 'partially_paid'] } }).sort({ dueDate: 1, _id: 1 }).lean()) {
      if (left <= 0) break;
      const amount = r2(Math.min(left, inv.balance)); allocations.push({ invoice: inv._id, invoiceNo: inv.no, amount }); left = r2(left - amount);
    }
  }
  const used = r2(sum(allocations, (a) => a.amount));
  if (used > settles) throw bad(`Allocated NPR ${money(used)} is more than the NPR ${money(settles)} being settled`);
  return { ...b, [s.party]: party, [s.party === 'supplier' ? 'customer' : 'supplier']: undefined, allocations, unallocated: r2(settles - used) };
}
export async function createPayment(b: any) {
  const [d] = await Payment.create([{ ...(await paymentBody(b)), no: await nextNo(side(b.kind).prefix, b.date) }]);
  await audit('create', 'Payment', d); return d;
}
export const updatePaymentBody = (b: any, d: any) => paymentBody({ ...b, kind: d.kind });
export async function submitPayment(id: string) {
  const d = await get(Payment, id); need(d, 'draft', 'rejected');
  const { approval } = await getSettings();
  if (d.kind === 'supplier_payment' && d.amount > approval.supplierPaymentAbove) {
    const s = await Supplier.findById(d.supplier).lean() as any;
    d.status = 'pending'; await d.save();
    await requestApproval({ docType: 'Payment', doc: d, amount: d.amount, title: `Payment to ${s.name}` });
    return d;
  }
  return postPayment(d);
}
async function postPayment(d: any) {
  const s = side(d.kind); const pay = d.kind === 'supplier_payment'; const settles = r2(d.amount + d.tdsAmount);
  await assertMoneyAccount(d.account, pay ? d.amount : 0);
  for (const a of d.allocations) {
    const inv = await get(s.M, a.invoice);
    if (!['posted', 'partially_paid'].includes(inv.status) || a.amount > inv.balance) throw conflict(`${inv.no} changed since this was entered. It now has NPR ${money(inv.balance)} outstanding. Edit the allocation.`);
    inv[s.field] = r2(inv[s.field] + a.amount); settle(inv, s.field); await inv.save();
  }
  await post({ date: d.date, sourceType: 'Payment', sourceId: d._id, refNo: d.no, narration: `${pay ? 'Payment to supplier' : 'Receipt from customer'} ${d.no}${d.reference ? ` (${d.reference})` : ''}`, lines: pay
    ? [{ code: ACC.payable, debit: settles, partyType: 'supplier', party: d.supplier }, { account: d.account, credit: d.amount }, { code: ACC.tdsPayable, credit: d.tdsAmount }]
    : [{ account: d.account, debit: d.amount }, { code: ACC.tdsReceivable, debit: d.tdsAmount }, { code: ACC.receivable, credit: settles, partyType: 'customer', party: d.customer }] });
  d.status = 'posted'; await d.save(); await audit('post', 'Payment', d); return d;
}
registerApproval('Payment', { permission: 'payments:approve', link: '/finance/payments', approve: async (id) => postPayment(await get(Payment, id)), reject: (id) => Payment.updateOne({ _id: id }, { status: 'rejected' }) });
export async function cancelPayment(id: string, reason: string) {
  const d = await get(Payment, id); need(d, 'draft', 'pending', 'rejected', 'posted'); const s = side(d.kind);
  if (d.status === 'posted') {
    for (const a of d.allocations) { const inv = await get(s.M, a.invoice); inv[s.field] = r2(inv[s.field] - a.amount); settle(inv, s.field); await inv.save(); }
    await reverseSource('Payment', d._id, 'post', reason);
  }
  await cancelApproval(d._id); d.status = 'cancelled'; d.notes = [d.notes, `Cancelled: ${reason}`].filter(Boolean).join('\n'); await d.save(); await audit('cancel', 'Payment', d, { summary: reason }); return d;
}

// ---- Expenses
export async function expenseBody(b: any) {
  const c = await get(Account, b.category);
  if (c.type !== 'expense' || c.isSystem) throw bad('Choose an expense category');
  await assertMoneyAccount(b.paidFrom);
  const tdsAmount = r2((b.amount * (b.tdsRate ?? 0)) / 100);
  return { ...b, tdsAmount, total: r2(b.amount + (b.vatAmount ?? 0)) };
}
export async function createExpense(b: any) {
  const [d] = await Expense.create([{ ...(await expenseBody(b)), no: await nextNo('EXP', b.date) }]);
  await audit('create', 'Expense', d); return d;
}
export async function submitExpense(id: string) {
  const d = await get(Expense, id); need(d, 'draft', 'rejected');
  if (d.total > (await getSettings()).approval.expenseAbove) {
    d.status = 'pending'; await d.save(); await requestApproval({ docType: 'Expense', doc: d, amount: d.total, title: d.description }); return d;
  }
  return postExpense(d);
}
async function postExpense(d: any) {
  await assertMoneyAccount(d.paidFrom, r2(d.total - d.tdsAmount));
  await post({ date: d.date, sourceType: 'Expense', sourceId: d._id, refNo: d.no, narration: d.description, lines: [
    { account: d.category, debit: d.amount }, { code: ACC.vatReceivable, debit: d.vatAmount }, { code: ACC.tdsPayable, credit: d.tdsAmount }, { account: d.paidFrom, credit: r2(d.total - d.tdsAmount) },
  ] });
  d.status = 'posted'; await d.save(); await audit('post', 'Expense', d); return d;
}
registerApproval('Expense', { permission: 'expenses:approve', link: '/finance/expenses', approve: async (id) => postExpense(await get(Expense, id)), reject: (id) => Expense.updateOne({ _id: id }, { status: 'rejected' }) });
export async function cancelExpense(id: string, reason: string) {
  const d = await get(Expense, id); need(d, 'draft', 'pending', 'rejected', 'posted');
  if (d.status === 'posted') await reverseSource('Expense', d._id, 'post', reason);
  await cancelApproval(d._id); d.status = 'cancelled'; await d.save(); await audit('cancel', 'Expense', d, { summary: reason }); return d;
}

// ---- Leave and payroll
export async function leaveBody(b: any) {
  if (b.to < b.from) throw bad('End date cannot be before the start date');
  return { ...b, days: Math.round((b.to - b.from) / 86400000) + 1 };
}
export async function submitLeave(id: string) {
  const d = await get(LeaveRequest, id); need(d, 'draft', 'rejected');
  const e = await Employee.findById(d.employee).lean() as any;
  d.status = 'pending'; await d.save(); await requestApproval({ docType: 'LeaveRequest', doc: d, title: `${e.name}: ${d.days} day(s) of ${d.type} leave`, reason: d.reason }); return d;
}
registerApproval('LeaveRequest', {
  permission: 'hr:approve', link: '/hr/leave',
  approve: async (id) => {
    const d = await get(LeaveRequest, id);
    for (let t = d.from; t <= d.to; t = addDays(t, 1)) await Attendance.updateOne({ employee: d.employee, date: t }, { $set: { status: d.type === 'unpaid' ? 'absent' : 'leave', note: d.no } }, { upsert: true });
    d.status = 'approved'; await d.save();
  },
  reject: (id) => LeaveRequest.updateOne({ _id: id }, { status: 'rejected' }),
});

export async function createPayroll(b: { month: string; date: Date }) {
  const [y, m] = b.month.split('-').map(Number); const from = dayUtc(y, m - 1, 1); const to = dayUtc(y, m, 1);
  if (await PayrollRun.exists({ month: b.month, status: { $ne: 'rejected' } })) throw conflict(`Payroll for ${b.month} already exists`);
  const { payroll } = await getSettings();
  const emps = await Employee.find({ status: { $ne: 'left' }, $or: [{ joinedOn: null }, { joinedOn: { $lt: to } }] }).sort({ code: 1 }).lean() as any[];
  if (!emps.length) throw bad('There are no active employees');
  const att = await Attendance.find({ date: { $gte: from, $lt: to }, status: { $in: ['absent', 'half_day'] } }).lean() as any[];
  const lines = emps.map((e) => {
    const absentDays = sum(att.filter((a) => String(a.employee) === String(e._id)), (a) => (a.status === 'absent' ? 1 : 0.5));
    const full = r2(e.basicSalary + e.allowance);
    const absentDeduction = Math.min(full, r2((full / payroll.daysPerMonth) * absentDays));
    const gross = r2(full - absentDeduction);
    const ssfEmployee = e.ssfEnrolled ? r2((e.basicSalary * payroll.ssfEmployeePct) / 100) : 0; const ssfEmployer = e.ssfEnrolled ? r2((e.basicSalary * payroll.ssfEmployerPct) / 100) : 0;
    const net = r2(gross - ssfEmployee - e.monthlyTds);
    if (net < 0) throw bad(`${e.name}: deductions are larger than the salary for ${b.month}`);
    return { employee: e._id, basic: e.basicSalary, allowance: e.allowance, absentDays, absentDeduction, gross, ssfEmployee, ssfEmployer, tds: e.monthlyTds, net };
  });
  const t = (k: string) => r2(sum(lines, (l: any) => l[k]));
  const [d] = await PayrollRun.create([{ no: await nextNo('PAY', b.date), ...b, lines, gross: t('gross'), ssfEmployee: t('ssfEmployee'), ssfEmployer: t('ssfEmployer'), tds: t('tds'), net: t('net') }]);
  await audit('create', 'PayrollRun', d); return d;
}
export async function submitPayroll(id: string) {
  const d = await get(PayrollRun, id); need(d, 'draft'); d.status = 'pending'; await d.save();
  await requestApproval({ docType: 'PayrollRun', doc: d, amount: d.net, title: `Payroll for ${d.month}, ${d.lines.length} employees` }); return d;
}
registerApproval('PayrollRun', {
  permission: 'payroll:approve', link: '/hr/payroll',
  approve: async (id) => {
    const d = await get(PayrollRun, id);
    await post({ date: d.date, sourceType: 'PayrollRun', sourceId: d._id, refNo: d.no, narration: `Payroll for ${d.month}`, lines: [
      { code: ACC.salaries, debit: d.gross }, { code: ACC.ssfExpense, debit: d.ssfEmployer }, { code: ACC.salaryPayable, credit: d.net }, { code: ACC.tdsPayable, credit: d.tds }, { code: ACC.ssfPayable, credit: r2(d.ssfEmployee + d.ssfEmployer) },
    ] });
    d.status = 'posted'; await d.save();
  },
  reject: (id) => PayrollRun.updateOne({ _id: id }, { status: 'rejected' }),
});
export async function payPayroll(id: string, b: { account: string; date: Date }) {
  const d = await get(PayrollRun, id); need(d, 'posted'); const a = await assertMoneyAccount(b.account, d.net);
  await post({ date: b.date, sourceType: 'PayrollRun', sourceId: d._id, event: 'pay', refNo: d.no, narration: `Salaries paid for ${d.month}`, lines: [{ code: ACC.salaryPayable, debit: d.net }, { account: a._id, credit: d.net }] });
  d.status = 'paid'; d.paidFrom = a._id; d.paidOn = b.date; await d.save(); await audit('pay', 'PayrollRun', d); return d;
}
