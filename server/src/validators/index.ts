import { z } from 'zod';

const blank = (v: unknown) => (v === '' || v === null ? undefined : v);
export const id = z.string().regex(/^[0-9a-f]{24}$/i, 'Please choose a value');
const oid = z.preprocess(blank, id.optional());
const text = (max = 200) => z.preprocess(blank, z.string().trim().max(max).optional());
const req = (max = 200) => z.string({ error: 'Required' }).trim().min(1, 'Required').max(max);
export const day = z.string({ error: 'Choose a date' }).regex(/^\d{4}-\d{2}-\d{2}/, 'Choose a date').transform((s, c) => { const d = new Date(`${s.slice(0, 10)}T00:00:00Z`); if (Number.isNaN(d.getTime()) || d.getUTCFullYear() < 2000 || d.getUTCFullYear() > 2090) { c.addIssue({ code: 'custom', message: 'Enter a valid date' }); return z.NEVER; } return d; });
const optDay = z.preprocess(blank, day.optional());
const n = (min = 0, max = 1e11) => z.preprocess(blank, z.coerce.number({ error: 'Enter a number' }).finite().min(min).max(max).default(0));
const optN = (min = 0, max = 1e11) => z.preprocess(blank, z.coerce.number({ error: 'Enter a number' }).finite().min(min).max(max).optional());
const pos = z.coerce.number({ error: 'Enter a number' }).finite().positive('Must be greater than zero').max(1e11);
const pct = n(0, 100);
const flag = z.boolean().default(true);
const email = z.preprocess(blank, z.email('Enter a valid email').optional());
const phone = z.preprocess(blank, z.string().regex(/^[+\d][\d\s-]{6,17}$/, 'Enter a valid phone number').optional());
const pan = z.preprocess(blank, z.string().regex(/^\d{9}$/, 'PAN must have 9 digits').optional());
const address = z.object({ line: text(), city: text(80), district: text(80), province: text(80) }).optional();
const en = <T extends string>(...v: [T, ...T[]]) => z.enum(v, { error: 'Please choose a value' });
export const reason = z.object({ reason: req(500) });

const tradeLine = z.object({ item: id, description: text(), qty: pos, rate: optN(), discountPct: pct, taxable: z.boolean().optional() });
const lines = z.array(tradeLine).min(1, 'Add at least one item').max(100);

export const V = {
  supplier: z.object({ code: req(20), name: req(), contactPerson: text(), phone, email, address, panNo: pan, vatRegistered: z.boolean().optional(), category: en('raw_material', 'packaging', 'services', 'machinery', 'other'), paymentTermsDays: n(0, 365), creditLimit: n(), bankName: text(), bankAccount: text(40), tdsRate: pct, rating: n(0, 5), notes: text(1000), isActive: flag }),
  customer: z.object({ code: req(20), name: req(), type: en('distributor', 'wholesaler', 'retailer', 'institution', 'individual'), contactPerson: text(), phone, email, address, panNo: pan, creditLimit: n(), creditDays: n(0, 365), notes: text(1000), isActive: flag }),
  warehouse: z.object({ code: req(20), name: req(), location: text(), isActive: flag }),
  item: z.object({ code: req(30), name: req(), category: en('raw_material', 'packaging', 'bulk_oil', 'cake', 'finished'), uom: en('KG', 'LTR', 'PCS', 'SET'), hsCode: text(20), purchaseRate: n(), sellingPrice: n(), taxable: flag, reorderLevel: n(), reorderQty: n(), shelfLifeDays: n(0, 5000), description: text(500), isActive: flag }),
  purchaseRequest: z.object({ date: day, requiredBy: optDay, department: text(80), purpose: text(500), lines: z.array(z.object({ item: id, qty: pos, rate: n(), note: text() })).min(1, 'Add at least one item') }),
  convertPR: z.object({ supplier: id, warehouse: id }),
  purchaseOrder: z.object({ date: day, expectedDate: optDay, supplier: id, warehouse: id, lines, terms: text(1000) }),
  grn: z.object({ date: day, purchaseOrder: id, warehouse: oid, vehicleNo: text(40), challanNo: text(40), remarks: text(500), lines: z.array(z.object({ poLine: text(24), item: id, receivedQty: n(), rejectedQty: n(), batchNo: text(40), moisturePct: optN(0, 100), oilContentPct: optN(0, 100), rejectReason: text() })).min(1) }),
  purchaseInvoice: z.object({ supplierInvoiceNo: req(60), date: day, dueDate: optDay, grn: id, lines: z.array(z.object({ grnLine: text(24), item: id, rate: optN(), taxable: z.boolean().optional() })).optional() }),
  purchaseReturn: z.object({ date: day, grn: id, reason: req(500), lines: z.array(z.object({ grnLine: text(24), item: id, qty: n() })).min(1) }),
  payment: z.object({ kind: en('supplier_payment', 'customer_receipt'), date: day, supplier: oid, customer: oid, method: en('cash', 'bank_transfer', 'cheque', 'digital_wallet'), account: id, reference: text(80), amount: pos, tdsAmount: n(), allocations: z.array(z.object({ invoice: id, amount: n() })).optional(), notes: text(500) }),
  adjustment: z.object({ date: day, item: id, warehouse: id, direction: en('decrease', 'increase'), qty: pos, unitCost: n(), batchNo: text(60), reason: req(500), includeHeld: z.boolean().optional() }),
  transfer: z.object({ date: day, item: id, fromWarehouse: id, toWarehouse: id, qty: pos, batchNo: text(60), note: text(500) }),
  machine: z.object({ code: req(20), name: req(), type: text(80), manufacturer: text(80), model: text(80), capacityKgPerHour: pos, powerKw: n(), installedOn: optDay, serviceIntervalHours: n(), status: en('operational', 'maintenance', 'breakdown', 'retired'), notes: text(1000) }),
  maintenance: z.object({ machine: id, date: day, type: en('preventive', 'corrective', 'breakdown', 'inspection'), description: req(500), partsReplaced: text(300), performedBy: text(), downtimeHours: n(0, 10000), cost: n(), nextDueDate: optDay, status: en('scheduled', 'completed', 'cancelled') }),
  batch: z.object({ date: day, seedItem: id, oilItem: id, cakeItem: id, rawWarehouse: id, outputWarehouse: id, supervisor: oid, remarks: text(1000), runs: z.array(z.object({ machine: id, shift: text(20), operator: oid, seedInputKg: pos })).min(1, 'Add at least one machine') }),
  issueMore: z.object({ machine: id, qty: pos }),
  complete: z.object({ completedOn: day, remarks: text(1000), runs: z.array(z.object({ machine: id, oilOutputKg: n(), cakeOutputKg: n(), runningHours: n(0, 10000), downtimeHours: n(0, 10000), downtimeReason: text() })).min(1), prices: z.object({ oilPricePerKg: optN(), cakePricePerKg: optN() }).optional() }),
  qc: z.object({ date: day, stage: en('raw_material', 'bulk_oil', 'finished'), refId: id, inspector: text(), appearance: text(), remarks: text(1000), rejectAnyway: z.boolean().optional(), parameters: z.array(z.object({ name: req(80), value: z.coerce.number() })) }),
  packSize: z.object({ name: req(40), volumeMl: pos, finishedItem: id, labourPerUnit: n(), isActive: flag, materials: z.array(z.object({ item: id, qtyPerUnit: pos })).min(1, 'Add at least one packaging material') }),
  packaging: z.object({ date: day, packSize: id, productionBatch: id, plannedUnits: z.coerce.number().int('Whole units only').positive(), remarks: text(500) }),
  completePack: z.object({ goodUnits: z.coerce.number().int().min(0), rejectedUnits: z.preprocess(blank, z.coerce.number().int().min(0).default(0)), oilLossKg: n() }),
  quotation: z.object({ date: day, validUntil: optDay, customer: id, lines, terms: text(1000) }),
  convertQuote: z.object({ warehouse: id, deliveryDate: optDay }),
  salesOrder: z.object({ date: day, deliveryDate: optDay, customer: id, warehouse: id, lines, terms: text(1000) }),
  dispatch: z.object({ date: day, salesOrder: id, vehicleNo: text(40), driverName: text(80), driverPhone: phone, deliveryAddress: text(300), remarks: text(500), lines: z.array(z.object({ soLine: text(24), item: id, qty: n() })).min(1) }),
  deliver: z.object({ deliveredOn: day, receivedBy: req(80) }),
  salesInvoice: z.object({ date: day, dueDate: optDay, salesOrder: id, lines: z.array(z.object({ soLine: text(24), item: id, qty: n() })).optional() }),
  account: z.object({ code: z.string().regex(/^\d{4,6}$/, 'Use 4 to 6 digits'), name: req(), type: en('asset', 'liability', 'equity', 'income', 'expense'), group: text(80), isCash: z.boolean().optional(), isBank: z.boolean().optional(), bankAccountNo: text(40), description: text(300), isActive: flag }),
  journal: z.object({ date: day, refNo: text(60), narration: req(500), lines: z.array(z.object({ account: id, debit: n(), credit: n(), memo: text() })).min(2, 'Add at least two lines') }),
  expense: z.object({ date: day, category: id, description: req(300), payee: text(), billNo: text(60), amount: pos, vatAmount: n(), tdsRate: pct, paidFrom: id }),
  employee: z.object({ code: req(20), name: req(), department: en('production', 'quality', 'packaging', 'store', 'sales', 'marketing', 'accounts', 'administration'), designation: text(80), phone, email, address, citizenshipNo: text(40), panNo: pan, joinedOn: optDay, basicSalary: optN(), allowance: optN(), monthlyTds: optN(), ssfEnrolled: z.boolean().optional(), ssfNo: text(40), bankName: text(80), bankAccount: text(40), status: en('active', 'on_leave', 'left') }),
  attendance: z.object({ employee: id, date: day, status: en('present', 'absent', 'half_day', 'leave', 'holiday'), checkIn: text(10), checkOut: text(10), overtimeHours: n(0, 24), note: text() }),
  attendanceBulk: z.object({ date: day, rows: z.array(z.object({ employee: id, status: en('present', 'absent', 'half_day', 'leave', 'holiday') })).min(1).max(500) }),
  leave: z.object({ employee: id, type: en('home', 'sick', 'casual', 'maternity', 'unpaid'), from: day, to: day, reason: text(500) }),
  payroll: z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose a month'), date: day }),
  payPayroll: z.object({ account: id, date: day }),
  campaign: z.object({ name: req(), channel: en('facebook', 'instagram', 'tiktok', 'youtube', 'google', 'radio', 'print', 'event', 'outdoor'), objective: text(300), startDate: day, endDate: optDay, budget: n(), spent: n(), impressions: n(), clicks: n(), leads: n(), conversions: n(), revenue: n(), owner: text(80), status: en('planned', 'active', 'paused', 'completed'), notes: text(1000) }),
  lead: z.object({ name: req(), business: text(), phone, email, city: text(80), source: en('facebook', 'instagram', 'tiktok', 'website', 'referral', 'event', 'field_visit', 'phone'), campaign: oid, interest: text(300), expectedValue: n(), followUpOn: optDay, assignedTo: text(80), notes: text(1000), status: en('new', 'contacted', 'qualified', 'lost') }),
  content: z.object({ title: req(), platform: en('facebook', 'instagram', 'tiktok', 'youtube', 'website', 'print'), campaign: oid, scheduledOn: day, caption: text(2000), assignedTo: text(80), status: en('idea', 'in_design', 'scheduled', 'published'), url: z.preprocess(blank, z.url({ protocol: /^https?$/, error: 'Enter a full web address' }).optional()) }),
  user: z.object({ name: req(), email: z.email('Enter a valid email'), phone, role: id, isActive: flag, password: z.preprocess(blank, z.string().min(10, 'Use at least 10 characters').max(72).optional()) }),
  settings: {
    company: z.object({ name: req(), brand: req(), address: req(300), phone: z.string().max(60), email: z.string().max(120), panNo: z.string().regex(/^(\d{9})?$/, 'PAN must have 9 digits') }),
    tax: z.object({ vatRate: pct, defaultTdsRate: pct }),
    costing: z.object({ method: en('sales_value', 'net_realisable_value', 'weight'), densityKgPerLitre: z.coerce.number().min(0.5).max(1.5), oilPricePerKg: n(), cakePricePerKg: n(), oilFurtherCostPerKg: n(), cakeFurtherCostPerKg: n(), labourPerKgSeed: n(), overheadPerKgSeed: n(), electricityPerMachineHour: n(), maintenancePerMachineHour: n(), expectedOilYieldPct: pct, maxWastagePct: pct }),
    stock: z.object({ deductionPolicy: en('on_dispatch', 'on_delivery'), overReceiptTolerancePct: pct, holdOilForQc: z.boolean() }),
    sales: z.object({ maxDiscountPct: pct, invoicePolicy: en('ordered', 'dispatched'), enforceCreditLimit: z.boolean(), quotationValidDays: n(1, 365) }),
    approval: z.object({ purchaseOrderAbove: n(), expenseAbove: n(), supplierPaymentAbove: n(), adjustmentAbove: n() }),
    payroll: z.object({ ssfEmployeePct: pct, ssfEmployerPct: pct, daysPerMonth: n(1, 31) }),
    finance: z.object({ lockDate: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/) }),
    quality: z.record(z.enum(['raw_material', 'bulk_oil', 'finished']), z.array(z.object({ name: req(80), unit: z.string().max(30), min: z.coerce.number(), max: z.coerce.number() })).min(1)),
  } as Record<string, z.ZodType>,
};
