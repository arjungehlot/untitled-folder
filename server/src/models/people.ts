import { address } from './system.js';
import { define, num, ref, reqDate, reqStr, status, str, sub } from './base.js';

export const Employee = define('Employee', {
  code: { ...reqStr, unique: true }, name: reqStr, department: status(['production', 'quality', 'packaging', 'store', 'sales', 'marketing', 'accounts', 'administration']),
  designation: str, phone: str, email: str, address, citizenshipNo: str, panNo: str, joinedOn: Date, basicSalary: num(), allowance: num(), monthlyTds: num(),
  ssfEnrolled: Boolean, ssfNo: str, bankName: str, bankAccount: str, status: status(['active', 'on_leave', 'left']),
});
export const Attendance = define('Attendance', {
  employee: ref('Employee', true), date: reqDate, status: status(['present', 'absent', 'half_day', 'leave', 'holiday']), checkIn: str, checkOut: str, overtimeHours: num(), note: str,
}, [[{ employee: 1, date: 1 }, { unique: true }], [{ date: -1 }]]);
export const LeaveRequest = define('LeaveRequest', {
  no: { ...reqStr, unique: true }, employee: ref('Employee', true), type: status(['home', 'sick', 'casual', 'maternity', 'unpaid']), from: reqDate, to: reqDate, days: num(), reason: str,
  status: status(['draft', 'pending', 'approved', 'rejected']),
});
export const PayrollRun = define('PayrollRun', {
  no: { ...reqStr, unique: true }, month: reqStr, date: reqDate,
  lines: [sub({ employee: ref('Employee', true), basic: num(), allowance: num(), absentDays: num(), absentDeduction: num(), gross: num(), ssfEmployee: num(), ssfEmployer: num(), tds: num(), net: num() }, false)],
  gross: num(), ssfEmployee: num(), ssfEmployer: num(), tds: num(), net: num(), paidFrom: ref('Account'), paidOn: Date,
  status: status(['draft', 'pending', 'posted', 'paid', 'rejected']),
}, [[{ month: 1 }, { unique: true, partialFilterExpression: { status: { $in: ['draft', 'pending', 'posted', 'paid'] } } }]]);
export const Campaign = define('Campaign', {
  no: { ...reqStr, unique: true }, name: reqStr, channel: status(['facebook', 'instagram', 'tiktok', 'youtube', 'google', 'radio', 'print', 'event', 'outdoor']), objective: str,
  startDate: reqDate, endDate: Date, budget: num(), spent: num(), impressions: num(), clicks: num(), leads: num(), conversions: num(), revenue: num(),
  owner: str, status: status(['planned', 'active', 'paused', 'completed']), notes: str,
});
export const Lead = define('Lead', {
  no: { ...reqStr, unique: true }, name: reqStr, business: str, phone: str, email: str, city: str, source: status(['facebook', 'instagram', 'tiktok', 'website', 'referral', 'event', 'field_visit', 'phone']),
  campaign: ref('Campaign'), interest: str, expectedValue: num(), followUpOn: Date, assignedTo: str, notes: str, customer: ref('Customer'),
  status: status(['new', 'contacted', 'qualified', 'converted', 'lost']),
});
export const MarketingContent = define('MarketingContent', {
  title: reqStr, platform: status(['facebook', 'instagram', 'tiktok', 'youtube', 'website', 'print']), campaign: ref('Campaign'), scheduledOn: reqDate, caption: str, assignedTo: str,
  status: status(['idea', 'in_design', 'scheduled', 'published']), url: str,
});
