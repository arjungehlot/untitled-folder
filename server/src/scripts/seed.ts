/**
 * Demo data. Every record goes through the same services the application uses, so stock, costing and ledgers are real postings.
 * Usage: npm run seed            fills an empty database
 *        npm run seed -- --reset wipes this database first
 */
import mongoose from 'mongoose';
import { connectDb, syncIndexes } from '../config/db.js';
import { env } from '../config/env.js';
import * as M from '../models/index.js';
import { post } from '../services/accounting.js';
import { decide } from '../services/approvals.js';
import { bootstrap, createUser } from '../services/bootstrap.js';
import { nextNo } from '../services/core.js';
import { createAdjustment, submitAdjustment } from '../services/inventory.js';
import * as mny from '../services/money.js';
import * as prod from '../services/production.js';
import * as pur from '../services/purchase.js';
import * as sal from '../services/sales.js';
import { getSettings } from '../services/settings.js';
import { runAs, txn, type Actor } from '../utils/context.js';
import { addDays, today } from '../utils/date.js';

export const DEMO_PASSWORD = 'Himalaya@2083';
let s = 20830913; const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
const between = (a: number, b: number, dp = 0) => { const f = 10 ** dp; return Math.round((a + rnd() * (b - a)) * f) / f; };
const K = 3; // volume multiplier for the demo factory
const T = today(); const D = (n: number) => addDays(T, n);

export async function seed() {
  await bootstrap();
  const U: Record<string, Actor> = {};
  for (const [key, name, email, role] of [['owner', 'Ramesh Kumar Sah', 'owner', 'owner'], ['fm', 'Sunil Yadav', 'factory', 'factory_manager'], ['acc', 'Anita Jha', 'accounts', 'accountant'], ['sales', 'Bikash Mandal', 'sales', 'sales_executive'], ['dm', 'Priya Karna', 'marketing', 'digital_marketing']]) {
    const u = await createUser(name, `${email}@himalayapureoil.example`, role, DEMO_PASSWORD); const r = await M.Role.findById(u.role).lean() as any; U[key] = { id: String(u._id), name, roleKey: role, permissions: r.permissions, ip: 'seed' };
  }
  const as = <T,>(k: string, f: () => Promise<T>) => runAs(U[k], () => txn(f));
  const approve = async (doc: any) => { const a = await M.Approval.findOne({ docId: doc._id, status: 'pending' }); if (a) await as('owner', () => decide(String(a._id), 'approved')); };

  await M.Setting.create({ key: 'company', value: { phone: '+977 41-000000', email: 'info@himalayapureoil.example', panNo: '' } });
  const acct = async (c: string) => (await M.Account.findOne({ code: c }).lean() as any)._id; const cash = await acct('1000'); const bank = await acct('1020'); const bank2 = await acct('1030');
  const raw = (await M.Warehouse.findOne({ code: 'WH-RAW' }))._id; const main = (await M.Warehouse.findOne({ code: 'WH-MAIN' }))._id;
  await as('owner', () => post({ date: D(-165), sourceType: 'opening', refNo: 'OPENING', narration: 'Opening balances', lines: [{ account: cash, debit: 450000 }, { account: bank, debit: 12200000 }, { account: bank2, debit: 850000 }, { code: '1500', debit: 6800000 }, { code: '1510', debit: 4500000 }, { code: '2200', credit: 4800000 }, { code: '3000', credit: 20000000 }] }));

  // ---- Master data
  const I: Record<string, any> = {};
  const item = async (code: string, name: string, category: string, uom: string, buy: number, sell: number, reorder: number, x: any = {}) => { I[code] = await M.Item.create({ code, name, category, uom, purchaseRate: buy, sellingPrice: sell, reorderLevel: reorder, reorderQty: reorder * 2, taxable: true, ...x }); };
  await item('RM-001', 'Mustard Seed - Yellow', 'raw_material', 'KG', 118, 0, 3000, { taxable: false }); await item('RM-002', 'Mustard Seed - Black', 'raw_material', 'KG', 112, 0, 1500, { taxable: false });
  await item('PK-250', 'PET Bottle 250 ML', 'packaging', 'PCS', 6.5, 0, 6000); await item('PK-500', 'PET Bottle 500 ML', 'packaging', 'PCS', 9, 0, 1000); await item('PK-1000', 'PET Bottle 1 Litre', 'packaging', 'PCS', 14, 0, 1500); await item('PK-2000', 'HDPE Jar 2 Litre', 'packaging', 'PCS', 32, 0, 3000); await item('PK-5000', 'HDPE Jar 5 Litre', 'packaging', 'PCS', 68, 0, 250);
  await item('PK-CAP', 'Tamper-proof Cap', 'packaging', 'PCS', 1.6, 0, 3000); await item('PK-LBL', 'Printed Label Set', 'packaging', 'PCS', 2.2, 0, 3000);
  await item('BO-001', 'Mustard Oil - Bulk', 'bulk_oil', 'KG', 0, 355, 300, { shelfLifeDays: 365 }); await item('CK-001', 'Mustard Cake', 'cake', 'KG', 0, 48, 500, { taxable: false });
  const sizes: [string, string, number, number, string, number][] = [['FG-250', '250 ML', 250, 92, 'PK-250', 0.9], ['FG-500', '500 ML', 500, 176, 'PK-500', 1.1], ['FG-1000', '1 Litre', 1000, 338, 'PK-1000', 1.4], ['FG-2000', '2 Litre', 2000, 668, 'PK-2000', 2.2], ['FG-5000', '5 Litre', 5000, 1640, 'PK-5000', 4]];
  const P: Record<string, any> = {};
  for (const [code, name, ml, price, bottle, labour] of sizes) { await item(code, `Himalaya Pure Mustard Oil ${name}`, 'finished', 'PCS', 0, price, ml > 1000 ? 40 : 150, { shelfLifeDays: 365 }); P[code] = await M.PackSize.create({ name, volumeMl: ml, finishedItem: I[code]._id, labourPerUnit: labour, materials: [bottle, 'PK-CAP', 'PK-LBL'].map((c) => ({ item: I[c]._id, qtyPerUnit: 1 })) }); }

  const suppliers: any[] = [];
  for (const [i, [name, contact, city, district, category, terms]] of ([
    ['Mithila Krishi Traders', 'Shyam Thakur', 'Janakpur', 'Dhanusha', 'raw_material', 15], ['Sarlahi Tel Biu Bhandar', 'Rajendra Mahato', 'Malangwa', 'Sarlahi', 'raw_material', 15], ['Chitwan Agro Suppliers', 'Prakash Adhikari', 'Bharatpur', 'Chitwan', 'raw_material', 30], ['Siraha Kisan Sahakari', 'Dinesh Chaudhary', 'Lahan', 'Siraha', 'raw_material', 7], ['Dang Valley Oilseeds', 'Gopal Oli', 'Ghorahi', 'Dang', 'raw_material', 30],
    ['Birgunj Polymers', 'Manoj Agrawal', 'Birgunj', 'Parsa', 'packaging', 30], ['Terai Print & Pack', 'Santosh Gupta', 'Janakpur', 'Dhanusha', 'packaging', 30], ['Hetauda Plastic Udhyog', 'Kiran Lama', 'Hetauda', 'Makwanpur', 'packaging', 21], ['Janaki Engineering Works', 'Ashok Mistri', 'Janakpur', 'Dhanusha', 'machinery', 15], ['Dhanusha Transport Sewa', 'Lalit Sah', 'Dhalkebar', 'Dhanusha', 'services', 7],
  ] as any[]).entries()) suppliers.push(await M.Supplier.create({ code: `SUP-${String(i + 1).padStart(3, '0')}`, name, contactPerson: contact, phone: `+977 98000001${String(i).padStart(2, '0')}`, address: { city, district }, category, paymentTermsDays: terms, vatRegistered: category === 'packaging', tdsRate: 1.5, rating: between(3, 5) }));

  const customers: any[] = [];
  for (const [i, [name, contact, city, district, type, limit]] of ([
    ['Janaki Kirana Distributors', 'Mahesh Sah', 'Janakpur', 'Dhanusha', 'distributor', 900000], ['Kathmandu Valley Foods', 'Rabin Shrestha', 'Kalimati', 'Kathmandu', 'distributor', 1200000], ['Pokhara Grocery Wholesale', 'Suman Gurung', 'Pokhara', 'Kaski', 'wholesaler', 700000], ['Biratnagar Traders', 'Vivek Rathi', 'Biratnagar', 'Morang', 'distributor', 800000], ['Narayani Mart', 'Sita Poudel', 'Bharatpur', 'Chitwan', 'retailer', 250000],
    ['Mahendranagar Suppliers', 'Bishnu Bhatta', 'Mahendranagar', 'Kanchanpur', 'wholesaler', 400000], ['Lahan Khadya Bhandar', 'Arjun Yadav', 'Lahan', 'Siraha', 'wholesaler', 350000], ['Butwal Super Store', 'Nabin Pandey', 'Butwal', 'Rupandehi', 'retailer', 300000], ['Mithila Pashu Dana Udhyog', 'Ram Dev Yadav', 'Janakpur', 'Dhanusha', 'institution', 500000], ['Sunsari Dairy Cooperative', 'Hari Rai', 'Itahari', 'Sunsari', 'institution', 400000],
    ['Bardibas Trade House', 'Krishna Karki', 'Bardibas', 'Mahottari', 'wholesaler', 350000], ['Jaleshwar General Store', 'Pappu Jha', 'Jaleshwar', 'Mahottari', 'retailer', 150000], ['Hotel Sita Palace', 'Anil Mishra', 'Janakpur', 'Dhanusha', 'institution', 200000], ['Dharan Kirana Pasal', 'Milan Limbu', 'Dharan', 'Sunsari', 'retailer', 180000], ['Nepalgunj Agencies', 'Imran Khan', 'Nepalgunj', 'Banke', 'distributor', 600000],
    ['Hetauda Fresh Mart', 'Sarita Thapa', 'Hetauda', 'Makwanpur', 'retailer', 200000], ['Rajbiraj Traders', 'Umesh Chaudhary', 'Rajbiraj', 'Saptari', 'wholesaler', 300000], ['Lalitpur Organic Store', 'Prerana Maharjan', 'Patan', 'Lalitpur', 'retailer', 220000], ['Birgunj Wholesale Hub', 'Deepak Kalwar', 'Birgunj', 'Parsa', 'distributor', 750000], ['Gaushala Kirana Center', 'Sanjay Mahato', 'Gaushala', 'Mahottari', 'retailer', 120000],
  ] as any[]).entries()) customers.push(await M.Customer.create({ code: `CUS-${String(i + 1).padStart(4, '0')}`, name, contactPerson: contact, phone: `+977 98010001${String(i).padStart(2, '0')}`, address: { city, district }, type, creditLimit: limit * K, creditDays: type === 'retailer' ? 15 : 30 }));
  await M.Counter.create({ key: 'CUS', seq: 20 });

  const emps: any[] = [];
  for (const [i, [name, dep, des, basic]] of ([['Sunil Yadav', 'production', 'Factory Manager', 52000], ['Anita Jha', 'accounts', 'Accountant', 42000], ['Bikash Mandal', 'sales', 'Sales Executive', 34000], ['Priya Karna', 'marketing', 'Digital Marketing Manager', 40000], ['Rajesh Mahara', 'production', 'Expeller Operator', 22000], ['Suresh Paswan', 'production', 'Expeller Operator', 22000], ['Kamal Das', 'production', 'Expeller Operator', 21500], ['Sabita Chaudhary', 'quality', 'Lab Technician', 28000], ['Gita Devi Sah', 'packaging', 'Packaging Supervisor', 24000], ['Mina Kumari Ram', 'packaging', 'Packaging Worker', 18500], ['Hari Narayan Thakur', 'store', 'Store Keeper', 23000], ['Raju Khatwe', 'store', 'Driver', 21000]] as any[]).entries())
    emps.push(await M.Employee.create({ code: `EMP-${String(i + 1).padStart(3, '0')}`, name, department: dep, designation: des, basicSalary: basic, allowance: Math.round(basic * 0.2), monthlyTds: basic >= 40000 ? 450 : 0, ssfEnrolled: true, joinedOn: D(-400 - i * 23), phone: `+977 98020001${String(i).padStart(2, '0')}`, address: { city: 'Janakpur', district: 'Dhanusha' } }));
  for (let d = -75; d <= 0; d++) if (D(d).getUTCDay() !== 6) await M.Attendance.insertMany(emps.map((e) => { const r = rnd(); return { employee: e._id, date: D(d), status: r < 0.94 ? 'present' : r < 0.97 ? 'half_day' : 'absent', checkIn: r < 0.97 ? '08:00' : undefined, checkOut: r < 0.94 ? '17:00' : undefined }; }));

  const machines: any[] = [];
  for (const [code, name, cap, kw, y] of [['EXP-001', 'Oil Expeller 1', 150, 22, -1500], ['EXP-002', 'Oil Expeller 2', 150, 22, -1500], ['EXP-003', 'Oil Expeller 3', 110, 15, -700]] as any[]) machines.push(await M.Machine.create({ code, name, type: 'Screw oil expeller', capacityKgPerHour: cap, powerKw: kw, installedOn: D(y), serviceIntervalHours: 150, status: 'operational' }));

  // ---- Business activity, in date order
  type Ev = [number, () => Promise<void>]; const ev: Ev[] = []; const at = (d: number, f: () => Promise<void>) => { ev.push([d, f]); };
  const purchase = (d: number, sup: number, lines: any[], wh: any, stage: 'paid' | 'part' | 'invoiced' | 'grn' | 'grn_pending' | 'pending') => {
    let po: any; let g: any; let inv: any;
    at(d, async () => { po = await as('fm', () => pur.createPO({ date: D(d), expectedDate: D(d + 3), supplier: suppliers[sup]._id, warehouse: wh, lines, terms: 'Weight and moisture verified at the factory gate.' })); await as('fm', () => pur.submitPO(po._id)); if (stage !== 'pending') await approve(po); });
    if (stage === 'pending') return;
    at(d + 2, async () => { g = await as('fm', () => pur.createGRN({ date: D(d + 2), purchaseOrder: po._id, vehicleNo: `Ma 1 Kha ${between(1000, 9999)}`, challanNo: `CH-${between(100, 999)}`, lines: po.lines.map((l: any) => { const seedLine = l.qty >= 1000 && wh === raw; const rejectedQty = seedLine && rnd() < 0.3 ? between(10, 40) : 0; return { item: l.item, receivedQty: l.qty, rejectedQty, rejectReason: rejectedQty ? 'High moisture bags' : undefined, moisturePct: seedLine ? between(5.8, 7.8, 1) : undefined, oilContentPct: seedLine ? between(37, 41, 1) : undefined }; }) })); await as('fm', () => pur.submitGRN(g._id)); if (stage !== 'grn_pending') await approve(g); });
    if (stage === 'grn_pending' || stage === 'grn') return;
    at(d + 4, async () => { inv = await as('acc', () => pur.createPurchaseInvoice({ supplierInvoiceNo: `${suppliers[sup].code.slice(-3)}/${between(1000, 9999)}`, date: D(d + 4), grn: g._id })); inv = await as('acc', () => pur.postPurchaseInvoice(inv._id)); });
    if (stage !== 'invoiced') at(d + 14, async () => { const gross = stage === 'paid' ? inv.total : Math.round(inv.total * 0.5); const tds = sup === 5 ? Math.round(gross * 0.015) : 0; const p = await as('acc', () => mny.createPayment({ kind: 'supplier_payment', date: D(d + 14), supplier: inv.supplier, method: 'bank_transfer', account: bank, reference: `FT${between(100000, 999999)}`, amount: Math.round((gross - tds) * 100) / 100, tdsAmount: tds })); await as('acc', () => mny.submitPayment(p._id)); await approve(p); });
  };
  const sd = (q: number, r: number, c = 'RM-001') => [{ item: I[c]._id, qty: q * K, rate: r }];
  purchase(-160, 0, sd(3200, 114), raw, 'paid'); purchase(-152, 1, sd(2800, 115), raw, 'paid'); purchase(-140, 2, sd(3000, 116.5), raw, 'paid'); purchase(-126, 3, sd(2200, 115), raw, 'paid'); purchase(-112, 0, sd(2800, 117), raw, 'paid'); purchase(-98, 4, sd(2600, 118), raw, 'paid'); purchase(-84, 1, sd(2600, 118), raw, 'paid'); purchase(-70, 2, sd(2500, 119), raw, 'part'); purchase(-56, 3, sd(2000, 119.5), raw, 'paid'); purchase(-42, 0, sd(2400, 120), raw, 'part'); purchase(-28, 4, sd(2600, 121), raw, 'invoiced'); purchase(-15, 1, sd(1600, 109, 'RM-002'), raw, 'invoiced'); purchase(-5, 2, sd(2400, 122), raw, 'grn_pending'); purchase(-1, 0, sd(3000, 121.5), raw, 'pending');
  const pk = (o: Record<string, number>) => Object.entries(o).map(([c, q]) => ({ item: I[c]._id, qty: q * K }));
  purchase(-158, 5, pk({ 'PK-250': 4000, 'PK-500': 4500, 'PK-1000': 6000 }), main, 'paid'); purchase(-157, 7, pk({ 'PK-2000': 1200, 'PK-5000': 800 }), main, 'paid'); purchase(-156, 6, pk({ 'PK-CAP': 14000, 'PK-LBL': 14000 }), main, 'paid'); purchase(-75, 5, pk({ 'PK-500': 1500, 'PK-1000': 2500 }), main, 'paid'); purchase(-40, 6, pk({ 'PK-CAP': 5000, 'PK-LBL': 5000 }), main, 'invoiced'); purchase(-12, 7, pk({ 'PK-2000': 300, 'PK-5000': 300 }), main, 'grn');

  const mix: Record<string, number>[] = [{ 'FG-1000': 0.5, 'FG-500': 0.25, 'FG-5000': 0.25 }, { 'FG-1000': 0.4, 'FG-2000': 0.3, 'FG-250': 0.15, 'FG-500': 0.15 }];
  const batch = (d: number, q: number[], stage: 'done' | 'qc' | 'running' | 'planned', n: number) => {
    let b: any;
    at(d, async () => { const runs = q.map((k, i) => ({ machine: machines[i]._id, seedInputKg: k * K, shift: 'Day', operator: emps[4 + i]._id })).filter((r) => r.seedInputKg > 0); b = await as('fm', () => prod.createBatch({ date: D(d), seedItem: I['RM-001']._id, oilItem: I['BO-001']._id, cakeItem: I['CK-001']._id, rawWarehouse: raw, outputWarehouse: main, supervisor: emps[0]._id, runs })); if (stage !== 'planned') b = await as('fm', () => prod.startBatch(b._id)); });
    if (stage === 'planned' || stage === 'running') return;
    at(d + 1, async () => { const runs = b.runs.map((r: any, i: number) => { const oil = Math.round(r.seedInputKg * between(35.2, 37.4, 2)) / 100; const cake = Math.round(r.seedInputKg * between(59.2, 60.4, 2)) / 100; const cap = machines[i].capacityKgPerHour; const down = rnd() < 0.35 ? between(0.5, 2, 1) : 0; return { machine: r.machine, oilOutputKg: oil, cakeOutputKg: cake, runningHours: between((r.seedInputKg / cap) * 1.05, (r.seedInputKg / cap) * 1.2, 1), downtimeHours: down, downtimeReason: down ? ['Belt adjustment', 'Power cut', 'Worm cleaning'][between(0, 2)] : undefined }; }); b = await as('fm', () => prod.completeBatch(b._id, { completedOn: D(d + 1), runs })); });
    if (stage === 'qc') return;
    at(d + 2, async () => { await as('fm', () => prod.recordQC({ date: D(d + 2), stage: 'bulk_oil', refId: b._id, inspector: 'Sabita Chaudhary', appearance: 'Clear, golden, typical pungent aroma', parameters: [{ name: 'Acid value', value: between(1.2, 3.1, 2) }, { name: 'Moisture', value: between(0.06, 0.18, 2) }, { name: 'Refractive index at 40 C', value: between(1.4649, 1.4659, 4) }, { name: 'Iodine value', value: between(99, 107, 1) }] })); });
    at(d + 3, async () => { const { costing } = await getSettings(); for (const [c, share] of Object.entries(mix[n % 2])) { const ps = P[c]; const units = Math.floor((b.oilOutputKg * share * 0.94) / ((ps.volumeMl * costing.densityKgPerLitre) / 1000)); const r = await as('fm', () => prod.createPackaging({ date: D(d + 3), packSize: ps._id, productionBatch: b._id, plannedUnits: units })); const bad = between(0, 4); await as('fm', () => prod.completePackaging(r._id, { goodUnits: units - bad, rejectedUnits: bad, oilLossKg: between(0.3, 1.5, 1) })); } });
  };
  ([[-150, [1100, 1100, 600], 'done'], [-134, [1100, 1050, 650], 'done'], [-118, [1000, 1000, 700], 'done'], [-103, [1100, 1100, 500], 'done'], [-88, [1000, 1000, 600], 'done'], [-72, [1100, 1000, 600], 'done'], [-48, [1000, 1050, 550], 'done'], [-24, [1000, 1000, 500], 'done'], [-4, [900, 900, 0], 'qc'], [-1, [700, 0, 400], 'running'], [2, [900, 900, 500], 'planned']] as any[]).forEach(([d, q, st], n) => batch(d, q, st, n));

  let saleNo = 0;
  const sale = (d: number, c: number, o: Record<string, number>, stage: 'paid' | 'part' | 'invoiced' | 'transit' | 'confirmed' | 'approval', disc = 0) => {
    let so: any; let inv: any; const n = saleNo++;
    at(d, async () => { const lines = Object.entries(o).map(([k, q]) => ({ item: I[k]._id, qty: I[k].category === 'finished' ? Math.round(q * 0.76 * K) : q * K, discountPct: I[k].category === 'finished' ? disc : 0 }));
      if (n % 3 === 0 && stage !== 'approval') { const q = await as('sales', () => sal.createQuotation({ date: D(d - 3), customer: customers[c]._id, lines, terms: 'Prices are ex-factory, Janakpur.' })); await as('sales', () => sal.quoteStatus(q._id, 'sent')); await as('sales', async () => { const x = await M.Quotation.findById(q._id); x.status = 'accepted'; await x.save(); }); so = await as('sales', async () => sal.createSO({ date: D(d), customer: customers[c]._id, warehouse: main, deliveryDate: D(d + 3), quotation: q._id, lines })); await M.Quotation.updateOne({ _id: q._id }, { status: 'converted', salesOrder: so._id }); }
      else so = await as('sales', () => sal.createSO({ date: D(d), customer: customers[c]._id, warehouse: main, deliveryDate: D(d + 3), lines }));
      so = await as('sales', () => sal.confirmSO(so._id)); if (stage !== 'approval') await approve(so); });
    if (stage === 'confirmed' || stage === 'approval') return;
    at(d + 1, async () => { const x = await as('sales', () => sal.createDispatch({ date: D(d + 1), salesOrder: so._id, vehicleNo: `Na 5 Kha ${between(1000, 9999)}`, driverName: 'Raju Khatwe', driverPhone: '+977 9802000111', lines: so.lines.map((l: any) => ({ item: l.item, qty: l.qty })) })); await as('fm', () => sal.sendDispatch(x._id)); if (stage !== 'transit') await as('fm', () => sal.deliver(x._id, { deliveredOn: D(Math.min(0, d + 2)), receivedBy: customers[c].contactPerson }));
      inv = await as('acc', () => sal.createInvoice({ date: D(d + 1), salesOrder: so._id })); inv = await as('acc', () => sal.postInvoice(inv._id)); });
    if (stage === 'paid' || stage === 'part') at(Math.min(0, d + 18), async () => { const r = await as('acc', () => mny.createPayment({ kind: 'customer_receipt', date: D(Math.min(0, d + 18)), customer: customers[c]._id, method: n % 4 === 0 ? 'cheque' : 'bank_transfer', account: n % 2 ? bank : bank2, reference: `RC${between(100000, 999999)}`, amount: stage === 'paid' ? inv.total : Math.round(inv.total * 0.5), allocations: [{ invoice: inv._id, amount: stage === 'paid' ? inv.total : Math.round(inv.total * 0.5) }] })); await as('acc', () => mny.submitPayment(r._id)); });
  };
  sale(-144, 0, { 'FG-1000': 300, 'FG-500': 260, 'FG-5000': 30 }, 'paid', 2); sale(-142, 8, { 'CK-001': 1400 }, 'paid'); sale(-128, 1, { 'FG-1000': 480, 'FG-2000': 110, 'FG-250': 420 }, 'paid', 3); sale(-124, 9, { 'CK-001': 1500 }, 'paid'); sale(-110, 3, { 'FG-1000': 440, 'FG-500': 320, 'FG-5000': 28 }, 'paid', 3); sale(-106, 4, { 'FG-500': 140, 'FG-250': 180 }, 'paid'); sale(-97, 2, { 'FG-1000': 380, 'FG-2000': 120, 'FG-500': 180 }, 'paid', 2); sale(-94, 8, { 'CK-001': 1800 }, 'paid'); sale(-80, 18, { 'FG-1000': 480, 'FG-5000': 40 }, 'paid', 3); sale(-76, 7, { 'FG-500': 220, 'FG-1000': 90 }, 'paid'); sale(-64, 1, { 'FG-1000': 400, 'FG-2000': 130, 'FG-250': 480 }, 'paid', 3); sale(-60, 9, { 'CK-001': 1900 }, 'part'); sale(-50, 14, { 'FG-1000': 240, 'FG-500': 260, 'FG-5000': 20 }, 'part', 2); sale(-41, 0, { 'FG-1000': 380, 'FG-500': 300 }, 'paid', 2); sale(-33, 10, { 'FG-1000': 220, 'FG-250': 160 }, 'invoiced'); sale(-26, 16, { 'FG-2000': 90, 'FG-500': 200 }, 'invoiced', 1); sale(-19, 3, { 'FG-1000': 320, 'FG-5000': 40 }, 'invoiced', 2); sale(-12, 8, { 'CK-001': 2200 }, 'invoiced'); sale(-6, 5, { 'FG-1000': 200, 'FG-250': 200 }, 'invoiced'); sale(-2, 17, { 'FG-500': 160, 'FG-1000': 120 }, 'transit'); sale(-1, 2, { 'FG-1000': 180, 'FG-2000': 40 }, 'confirmed', 2); sale(0, 19, { 'FG-1000': 260, 'FG-500': 180 }, 'approval', 8);

  const expense = (d: number, code: string, description: string, amount: number, payee: string, vat = 0, from = bank, leave = false) => at(d, async () => { const e = await as('acc', async () => mny.createExpense({ date: D(d), category: await acct(code), description, amount, payee, vatAmount: vat, billNo: `B-${between(100, 9999)}`, paidFrom: from })); await as('acc', () => mny.submitExpense(e._id)); if (!leave) await approve(e); });
  for (let m = 0; m < 5; m++) { const d = -150 + m * 30; expense(d, '6000', 'Factory electricity bill', between(21000, 27000), 'Nepal Electricity Authority'); expense(d + 2, '6150', 'Internet and telephone', 3200, 'Local ISP', 416, cash); expense(d + 5, '6110', 'Delivery vehicle diesel', between(7000, 9800), 'Janakpur Petrol Pump', 0, cash); expense(d + 9, '6130', 'Social media campaign spend', between(9000, 16000), 'Digital agency'); expense(d + 12, '6170', 'Bank loan interest', between(36000, 39000), 'Bank'); }
  expense(-66, '6100', 'Expeller worm shaft re-metalling', 18500, 'Janaki Engineering Works', 2405); expense(0, '6100', 'Replacement barrel for EXP-003', 46000, 'Janaki Engineering Works', 5980, bank, true);
  for (let k = 2; k >= 1; k--) { const f = new Date(Date.UTC(T.getUTCFullYear(), T.getUTCMonth() - k + 1, 0)); const month = f.toISOString().slice(0, 7); const d = Math.round((f.getTime() - T.getTime()) / 86400000); at(d, async () => { const r = await as('acc', () => mny.createPayroll({ month, date: f })); await as('acc', () => mny.submitPayroll(r._id)); await approve(r); await as('acc', () => mny.payPayroll(r._id, { account: bank, date: f })); }); }
  const service = (d: number, m: number, type: string, description: string, h: number, cost: number, status = 'completed') => at(d, async () => { await as('fm', async () => { const [x] = await M.Maintenance.create([{ no: await prod.maintenanceNo(D(d)), machine: machines[m]._id, date: D(d), type, description, performedBy: 'Janaki Engineering Works', downtimeHours: h, cost, nextDueDate: D(d + 60), status }]); await prod.saveMaintenance(x); }); });
  service(-66, 0, 'corrective', 'Worm shaft re-metalled and choke ring replaced', 6, 18500); service(-60, 1, 'preventive', 'Gearbox oil change and bearing greasing', 3, 4200); service(-58, 2, 'preventive', 'Cage bars cleaned, belts tensioned', 2.5, 2600); service(-20, 0, 'preventive', 'Greasing and alignment check', 2, 2200); service(7, 2, 'preventive', 'Barrel replacement and alignment', 0, 0, 'scheduled');
  at(-30, async () => { const a = await as('fm', () => createAdjustment({ date: D(-30), item: I['PK-LBL']._id, warehouse: main, direction: 'decrease', qty: 60, unitCost: 0, reason: 'Water-damaged labels' })); await as('fm', () => submitAdjustment(a._id)); });

  for (const [, f] of ev.map((e, i) => [e[0], e[1], i] as const).sort((a, b) => a[0] - b[0] || a[2] - b[2])) await f();

  // ---- Items waiting for a decision, and marketing
  await as('acc', async () => { const inv = await M.PurchaseInvoice.findOne({ status: 'posted', supplier: suppliers[4]._id }); const p = await mny.createPayment({ kind: 'supplier_payment', date: T, supplier: suppliers[4]._id, method: 'cheque', account: bank, reference: 'CHQ-000451', amount: Math.round(inv.balance), allocations: [{ invoice: inv._id, amount: Math.floor(inv.balance) }] }); await mny.submitPayment(p._id); });
  await as('fm', async () => { const [l] = await M.LeaveRequest.create([{ ...(await mny.leaveBody({ employee: emps[5]._id, type: 'home', from: D(4), to: D(7), reason: 'Family function in Siraha' })), no: await nextNo('LV', D(4)) }]); await mny.submitLeave(l._id); });
  await as('fm', async () => { const [r] = await M.PurchaseRequest.create([{ ...(await pur.prBody({ date: T, requiredBy: D(14), department: 'Packaging', purpose: 'Caps and labels for the next production cycle', lines: [{ item: I['PK-CAP']._id, qty: 6000, rate: 1.6 }, { item: I['PK-LBL']._id, qty: 6000, rate: 2.2 }] })), no: await nextNo('PR', T) }]); await pur.submitPR(r._id); });
  const camps: any[] = [];
  await as('dm', async () => {
    for (const [name, channel, d, e, budget, spent, imp, clk, leads, conv, rev, st] of [['Dashain Festive Offer', 'facebook', -90, -65, 45000, 43800, 412000, 9850, 164, 38, 286000, 'completed'], ['Tihar Purity Reels', 'tiktok', -62, -45, 30000, 28600, 688000, 12400, 121, 22, 154000, 'completed'], ['Winter Kitchen Recipes', 'instagram', -20, 20, 35000, 14200, 164000, 4210, 58, 9, 62000, 'active'], ['Janakpur Haat Sampling', 'event', -10, 12, 25000, 11000, 0, 0, 74, 19, 48000, 'active'], ['Maghe Sankranti Push', 'facebook', 8, 20, 40000, 0, 0, 0, 0, 0, 0, 'planned']] as any[]) camps.push((await M.Campaign.create([{ no: await nextNo('CMP', D(d)), name, channel, startDate: D(d), endDate: D(e), budget, spent, impressions: imp, clicks: clk, leads, conversions: conv, revenue: rev, status: st, owner: 'Priya Karna', objective: 'Grow retail demand in Madhesh and Bagmati' }]))[0]);
    for (const [name, business, city, source, st, c, v, f] of [['Ganesh Shah', 'Shah Kirana', 'Kalaiya', 'facebook', 'new', 2, 60000, 1], ['Rita Basnet', 'Basnet Mart', 'Bhaktapur', 'instagram', 'contacted', 2, 90000, 0], ['Tek Bahadur Magar', 'Magar Store', 'Tansen', 'tiktok', 'qualified', 1, 75000, 2], ['Ajay Singh', 'Singh Traders', 'Gaur', 'event', 'new', 3, 120000, 0], ['Sushila Tamang', 'Himal Cafe', 'Dhulikhel', 'referral', 'contacted', undefined, 40000, 3], ['Md. Aslam', 'Aslam Stores', 'Rautahat', 'field_visit', 'lost', undefined, 30000, -10]] as any[]) await M.Lead.create([{ no: await nextNo('LD', T), name, business, city, source, status: st, campaign: c === undefined ? undefined : camps[c]._id, expectedValue: v, followUpOn: D(f), assignedTo: 'Bikash Mandal', interest: '1 Litre and 5 Litre packs', phone: '+977 9803000100' }]);
    for (const [title, platform, d, st, c] of [['Kachchi ghani process video', 'youtube', 3, 'in_design', 2], ['Saag recipe carousel', 'instagram', 1, 'scheduled', 2], ['Batch purity explainer', 'facebook', -4, 'published', 2], ['Sankranti til-chaku greeting', 'facebook', 14, 'idea', 4]] as any[]) await M.MarketingContent.create([{ title, platform, scheduledOn: D(d), status: st, campaign: camps[c]._id, assignedTo: 'Priya Karna' }]);
  });
  // Older demo notifications count as read; the latest ten stay new.
  const recent = await M.Notification.find().sort({ _id: -1 }).limit(10).select('_id').lean(); await M.Notification.updateMany({ _id: { $nin: recent.map((n: any) => n._id) } }, { readBy: Object.values(U).map((u) => u.id) });
}

if (process.argv[1]?.replaceAll('\\', '/').includes('scripts/seed')) {
  if (env.NODE_ENV === 'production') { console.error('Demo data cannot be loaded when NODE_ENV=production.'); process.exit(1); }
  await connectDb();
  if (await M.User.exists({})) { if (!process.argv.includes('--reset')) { console.error('This database already has data. Run "npm run seed -- --reset" to erase it and load the demo data.'); process.exit(1); } await mongoose.connection.dropDatabase(); }
  await syncIndexes(); console.log('Loading demo data. This takes about a minute...'); await seed(); console.log('Done. Demo sign-ins are listed in README.md.'); await mongoose.disconnect();
}
