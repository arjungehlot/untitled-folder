import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { connectDb, syncIndexes } from '../src/config/db.js';
import * as M from '../src/models/index.js';
import { bootstrap, createUser } from '../src/services/bootstrap.js';
import { allocateJointCost } from '../src/services/production.js';
import { amountInWords, money, r2 } from '../src/utils/num.js';
import { fiscalYear, iso, toBS } from '../src/utils/date.js';

const app = createApp(); const tok: Record<string, string> = {}; const ids: Record<string, string> = {}; const PW = 'TestPass12345';
const call = (who: string, method: 'get' | 'post' | 'put' | 'delete', url: string, body?: any, h: any = {}) => { let r = request(app)[method](`/api${url}`).set('Authorization', `Bearer ${tok[who]}`).set(h); return body ? r.send(body) : r; };
const ok = async (who: string, method: any, url: string, body?: any) => { const r = await call(who, method, url, body); if (r.status >= 300) throw new Error(`${method} ${url} -> ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
const day = iso(new Date()); const acct = async (c: string) => String((await M.Account.findOne({ code: c })).id);
const approveDoc = async (docId: string, who = 'owner') => { const a = await M.Approval.findOne({ docId, status: 'pending' }); return ok(who, 'post', `/approvals/${a.id}/approve`, {}); };
const level = async (item: string) => { const l = await M.StockLevel.find({ item }).lean() as any[]; return { onHand: r2(l.reduce((s, x) => s + x.onHand, 0)), reserved: r2(l.reduce((s, x) => s + x.reserved, 0)), held: r2(l.reduce((s, x) => s + x.held, 0)) }; };
const reconciled = async () => { const r = await ok('owner', 'get', '/reports/reconciliation'); for (const x of r.rows) expect(x, x.name).toMatchObject({ diff: 0, status: 'matched' }); };

beforeAll(async () => {
  await connectDb(); if (!mongoose.connection.name.endsWith('_test')) throw new Error('Refusing to run tests on a non-test database');
  await mongoose.connection.dropDatabase(); await syncIndexes(); await bootstrap();
  for (const [k, r] of [['owner', 'owner'], ['fm', 'factory_manager'], ['acc', 'accountant'], ['sales', 'sales_executive'], ['dm', 'digital_marketing']]) { await createUser(k, `${k}@test.example`, r, PW); tok[k] = (await request(app).post('/api/auth/login').send({ email: `${k}@test.example`, password: PW })).body.accessToken; }
  ids.raw = (await M.Warehouse.findOne({ code: 'WH-RAW' })).id; ids.main = (await M.Warehouse.findOne({ code: 'WH-MAIN' })).id; ids.bank = await acct('1020'); ids.cash = await acct('1000');
  const item = async (k: string, category: string, uom: string, x: any = {}) => { ids[k] = (await ok('owner', 'post', '/items', { code: k, name: k, category, uom, ...x }))._id; };
  await item('seed', 'raw_material', 'KG', { taxable: false }); await item('oil', 'bulk_oil', 'KG'); await item('cake', 'cake', 'KG', { taxable: false, sellingPrice: 48 }); await item('bottle', 'packaging', 'PCS'); await item('fg', 'finished', 'PCS', { sellingPrice: 340, shelfLifeDays: 365 });
  ids.sup = (await ok('owner', 'post', '/suppliers', { code: 'S1', name: 'Seed Supplier', category: 'raw_material' }))._id; ids.cus = (await ok('owner', 'post', '/customers', { code: 'C1', name: 'Buyer', type: 'retailer', creditLimit: 100000, creditDays: 15 }))._id;
  ids.m1 = (await ok('owner', 'post', '/machines', { code: 'EXP-001', name: 'E1', capacityKgPerHour: 150, status: 'operational' }))._id; ids.m2 = (await ok('owner', 'post', '/machines', { code: 'EXP-002', name: 'E2', capacityKgPerHour: 150, status: 'operational' }))._id;
  ids.pack = (await ok('owner', 'post', '/pack-sizes', { name: '1 Litre', volumeMl: 1000, finishedItem: ids.fg, labourPerUnit: 1, materials: [{ item: ids.bottle, qtyPerUnit: 1 }] }))._id;
  await ok('owner', 'post', '/journals', { date: day, narration: 'Capital', lines: [{ account: ids.bank, debit: 2000000 }, { account: await acct('3000'), credit: 2000000 }] });
});
afterAll(async () => { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });

const buy = async (item: string, wh: string, qty: number, rate: number) => {
  const po = await ok('fm', 'post', '/purchase-orders', { date: day, supplier: ids.sup, warehouse: wh, lines: [{ item, qty, rate }] }); await ok('fm', 'post', `/purchase-orders/${po._id}/submit`);
  if ((await M.PurchaseOrder.findById(po._id)).status === 'pending') await approveDoc(po._id);
  const g = await ok('fm', 'post', '/grns', { date: day, purchaseOrder: po._id, lines: [{ item, receivedQty: qty }] }); await ok('fm', 'post', `/grns/${g._id}/submit`); return { po, g };
};

describe('calculations', () => {
  it('allocates joint cost by relative sales value and loses nothing to rounding', () => {
    const c = allocateJointCost({ totalCost: 130000.01, oilKg: 360, cakeKg: 600, method: 'sales_value', oilPricePerKg: 355, cakePricePerKg: 48, oilFurtherCostPerKg: 0, cakeFurtherCostPerKg: 0, densityKgPerLitre: 0.91 });
    expect(c.oilCost).toBe(r2((130000.01 * 127800) / 156600)); expect(r2(c.oilCost + c.cakeCost)).toBe(130000.01); expect(c.cakeCost).toBeGreaterThan(0); expect(c.oilCostPerLitre).toBeCloseTo((c.oilCost / 360) * 0.91, 3); expect(c.grossMargin).toBe(r2(156600 - 130000.01));
  });
  it('supports weight and net realisable value methods', () => {
    const b = { totalCost: 1000, oilKg: 40, cakeKg: 60, oilPricePerKg: 300, cakePricePerKg: 50, oilFurtherCostPerKg: 20, cakeFurtherCostPerKg: 0, densityKgPerLitre: 0.91 };
    expect(allocateJointCost({ ...b, method: 'weight' }).oilCost).toBe(400); expect(allocateJointCost({ ...b, method: 'net_realisable_value' }).oilCost).toBe(r2((1000 * 11200) / 14200));
  });
  it('handles Nepali dates, fiscal year, and money words', () => {
    expect(toBS('2026-07-17')).toBe('2083-04-01'); expect(fiscalYear(new Date('2026-07-16')).label).toBe('2082/83'); expect(fiscalYear(new Date('2026-07-17')).label).toBe('2083/84');
    expect(money(1234567.5)).toBe('12,34,567.50'); expect(amountInWords(125000.5)).toBe('Rupees One Lakh Twenty Five Thousand and Fifty Paisa Only'); expect(r2(1.005)).toBe(1.01);
  });
});

describe('seed to sale', () => {
  it('raises raw stock only when the GRN is approved, and not by the person who raised it', async () => {
    const { po, g } = await buy(ids.seed, ids.raw, 2000, 120); ids.po = po._id; ids.grn = g._id; expect((await level(ids.seed)).onHand).toBe(0);
    const a = await M.Approval.findOne({ docId: g._id }); expect((await call('fm', 'post', `/approvals/${a.id}/approve`, {})).status).toBe(403); expect((await call('sales', 'post', `/approvals/${a.id}/approve`, {})).status).toBe(403);
    await approveDoc(g._id); expect((await level(ids.seed)).onHand).toBe(2000); expect((await call('owner', 'post', `/approvals/${a.id}/approve`, {})).status).toBe(409); expect((await level(ids.seed)).onHand).toBe(2000);
    const b = await buy(ids.bottle, ids.main, 1000, 14); await approveDoc(b.g._id); await reconciled();
  });
  it('rejects receiving more than ordered', async () => { const po = await ok('fm', 'post', '/purchase-orders', { date: day, supplier: ids.sup, warehouse: ids.raw, lines: [{ item: ids.seed, qty: 100, rate: 100 }] }); await ok('fm', 'post', `/purchase-orders/${po._id}/submit`); const g = await ok('fm', 'post', '/grns', { date: day, purchaseOrder: po._id, lines: [{ item: ids.seed, receivedQty: 150 }] }); expect((await call('fm', 'post', `/grns/${g._id}/submit`)).status).toBe(400); });
  it('posts the purchase invoice once, clears GRNI, and pays the supplier', async () => {
    const pi = await ok('acc', 'post', '/purchase-invoices', { supplierInvoiceNo: 'A-1', date: day, grn: ids.grn, lines: [{ item: ids.seed, rate: 121 }] }); expect(pi.total).toBe(242000);
    const both = await Promise.all([call('acc', 'post', `/purchase-invoices/${pi._id}/post`), call('acc', 'post', `/purchase-invoices/${pi._id}/post`)]); expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await M.JournalEntry.countDocuments({ sourceType: 'PurchaseInvoice', sourceId: pi._id })).toBe(1); expect((await M.Supplier.findById(ids.sup)).outstanding).toBe(242000);
    const p = await ok('acc', 'post', '/payments', { kind: 'supplier_payment', date: day, supplier: ids.sup, method: 'bank_transfer', account: ids.bank, reference: 'T1', amount: 98500, tdsAmount: 1500 }); await ok('acc', 'post', `/payments/${p._id}/submit`);
    expect((await M.Supplier.findById(ids.sup)).outstanding).toBe(142000); expect((await M.PurchaseInvoice.findById(pi._id))).toMatchObject({ balance: 142000, status: 'partially_paid' }); await reconciled();
    ids.pi = pi._id;
  });
  it('returns goods from the lot the supplier delivered', async () => { const r = await ok('acc', 'post', '/purchase-returns', { date: day, grn: ids.grn, reason: 'Fungus', lines: [{ item: ids.seed, qty: 100 }] }); await ok('acc', 'post', `/purchase-returns/${r._id}/post`); expect((await level(ids.seed)).onHand).toBe(1900); expect((await M.Supplier.findById(ids.sup)).outstanding).toBe(129900); await reconciled(); });

  it('runs one batch on two machines, refuses impossible output, and splits cost between oil and cake', async () => {
    const b = await ok('fm', 'post', '/production-batches', { date: day, seedItem: ids.seed, oilItem: ids.oil, cakeItem: ids.cake, rawWarehouse: ids.raw, outputWarehouse: ids.main, runs: [{ machine: ids.m1, seedInputKg: 600 }, { machine: ids.m2, seedInputKg: 400 }] }); ids.batch = b._id;
    await ok('fm', 'post', `/production-batches/${b._id}/start`); expect((await level(ids.seed)).onHand).toBe(900); await reconciled();
    const runs = (o1: number) => [{ machine: ids.m1, oilOutputKg: o1, cakeOutputKg: 360, runningHours: 4.5, downtimeHours: 0 }, { machine: ids.m2, oilOutputKg: 144, cakeOutputKg: 240, runningHours: 3, downtimeHours: 0 }];
    expect((await call('fm', 'post', `/production-batches/${b._id}/complete`, { completedOn: day, runs: runs(300) })).status).toBe(400); expect((await call('fm', 'post', `/production-batches/${b._id}/complete`, { completedOn: day, runs: runs(216), prices: { oilPricePerKg: 1 } })).status).toBe(403);
    await ok('fm', 'post', `/production-batches/${b._id}/complete`, { completedOn: day, runs: runs(216) }); const d = await ok('owner', 'get', `/production-batches/${b._id}`);
    expect(d).toMatchObject({ oilOutputKg: 360, cakeOutputKg: 600, wastageKg: 40, wastagePct: 4, qcStatus: 'pending' }); expect(d.runs).toHaveLength(2); expect(d.costs.material).toBe(120000); expect(r2(d.costing.oilCost + d.costing.cakeCost)).toBe(d.costs.total); expect(await level(ids.oil)).toMatchObject({ onHand: 360, held: 360 }); expect((await level(ids.cake)).onHand).toBe(600);
    expect((await M.Machine.findById(ids.m1))).toMatchObject({ seedInputKg: 600, oilOutputKg: 216, runningHours: 4.5 }); await reconciled();
    expect((await call('sales', 'get', `/production-batches/${b._id}`)).status).toBe(403);
  });
  it('blocks packaging until quality passes, then converts oil and bottles into finished goods', async () => {
    const body = { date: day, packSize: ids.pack, productionBatch: ids.batch, plannedUnits: 300 }; expect((await call('fm', 'post', '/packaging-runs', body)).status).toBe(400);
    const q = await ok('fm', 'post', '/quality-checks', { date: day, stage: 'bulk_oil', refId: ids.batch, parameters: [{ name: 'Acid value', value: 2 }, { name: 'Moisture', value: 0.1 }, { name: 'Refractive index at 40 C', value: 1.465 }, { name: 'Iodine value', value: 100 }] }); expect(q.result).toBe('passed'); ids.qc = q._id;
    const p = await ok('fm', 'post', '/packaging-runs', body); ids.run = p._id; await ok('fm', 'post', `/packaging-runs/${p._id}/complete`, { goodUnits: 298, rejectedUnits: 2, oilLossKg: 1 }); expect((await level(ids.oil)).onHand).toBe(86); expect((await level(ids.bottle)).onHand).toBe(700); expect((await level(ids.fg)).onHand).toBe(298);
    expect((await call('fm', 'post', `/packaging-runs/${p._id}/complete`, { goodUnits: 298 })).status).toBe(409); expect((await level(ids.fg)).onHand).toBe(298); await reconciled();
  });
  it('reserves on confirmation, and never oversells under concurrent orders', async () => {
    const mk = () => ok('sales', 'post', '/sales-orders', { date: day, customer: ids.cus, warehouse: ids.main, lines: [{ item: ids.fg, qty: 200, rate: 200 }] }); const [a, b] = [await mk(), await mk()];
    const r = await Promise.all([call('sales', 'post', `/sales-orders/${a._id}/confirm`), call('sales', 'post', `/sales-orders/${b._id}/confirm`)]); expect(r.map((x) => x.status).sort()).toEqual([200, 400]); expect(await level(ids.fg)).toMatchObject({ onHand: 298, reserved: 200 });
    const won = r[0].status === 200 ? a : b; await ok('sales', 'post', `/sales-orders/${won._id}/cancel`); expect((await level(ids.fg)).reserved).toBe(0);
  });
  it('dispatches, invoices, receives, and keeps the customer balance right', async () => {
    const so = await ok('sales', 'post', '/sales-orders', { date: day, customer: ids.cus, warehouse: ids.main, lines: [{ item: ids.fg, qty: 100, discountPct: 5 }, { item: ids.cake, qty: 200 }] }); expect(so).toMatchObject({ discountTotal: 1700, taxableAmount: 32300, nonTaxableAmount: 9600, vatAmount: 4199, total: 46099 }); await ok('sales', 'post', `/sales-orders/${so._id}/confirm`); ids.so = so._id;
    const x = await ok('sales', 'post', '/dispatches', { date: day, salesOrder: so._id, vehicleNo: 'Na 1', lines: [{ item: ids.fg, qty: 60 }, { item: ids.cake, qty: 200 }] }); ids.disp = x._id; await ok('fm', 'post', `/dispatches/${x._id}/dispatch`); expect(await level(ids.fg)).toMatchObject({ onHand: 238, reserved: 40 }); await reconciled();
    await ok('fm', 'post', `/dispatches/${x._id}/cancel`, { reason: 'Truck broke down' }); expect(await level(ids.fg)).toMatchObject({ onHand: 298, reserved: 100 }); await reconciled();
    const y = await ok('sales', 'post', '/dispatches', { date: day, salesOrder: so._id, vehicleNo: 'Na 2', lines: [{ item: ids.fg, qty: 100 }, { item: ids.cake, qty: 200 }] }); await ok('fm', 'post', `/dispatches/${y._id}/dispatch`); await ok('fm', 'post', `/dispatches/${y._id}/deliver`, { deliveredOn: day, receivedBy: 'Ram' }); ids.disp = y._id;
    const i = await ok('sales', 'post', '/sales-invoices', { date: day, salesOrder: so._id }); expect(i.no).toMatch(/^DRAFT/); expect((await call('sales', 'post', `/sales-invoices/${i._id}/post`)).status).toBe(403); const posted = (await ok('acc', 'post', `/sales-invoices/${i._id}/post`)).record; expect(posted.no).toMatch(/^SI-\d{4}-00001$/); ids.si = i._id;
    expect((await M.Customer.findById(ids.cus)).outstanding).toBe(46099); expect((await call('acc', 'post', '/sales-invoices', { date: day, salesOrder: so._id })).status).toBe(400);
    const rc = await ok('acc', 'post', '/payments', { kind: 'customer_receipt', date: day, customer: ids.cus, method: 'cash', account: ids.cash, amount: 40000, allocations: [{ invoice: i._id, amount: 0 }] }); expect(rc.allocations).toHaveLength(1); await ok('acc', 'post', `/payments/${rc._id}/submit`); ids.rv = rc._id; expect((await M.Customer.findById(ids.cus)).outstanding).toBe(6099); expect((await M.SalesInvoice.findById(i._id)).balance).toBe(6099); expect((await call('acc', 'post', `/sales-invoices/${i._id}/cancel`, { reason: 'x' })).status).toBe(409);
    await ok('acc', 'post', `/payments/${rc._id}/cancel`, { reason: 'Wrong customer' }); expect((await M.Customer.findById(ids.cus)).outstanding).toBe(46099); await reconciled();
  });
  it('sends an order over the credit or discount limit for approval', async () => { const so = await ok('sales', 'post', '/sales-orders', { date: day, customer: ids.cus, warehouse: ids.main, lines: [{ item: ids.fg, qty: 10, discountPct: 20 }] }); expect((await ok('sales', 'post', `/sales-orders/${so._id}/confirm`)).record.status).toBe('pending'); expect((await level(ids.fg)).reserved).toBe(0); await approveDoc(so._id, 'acc'); expect((await level(ids.fg)).reserved).toBe(10); });
  it('deducts on delivery when that stock policy is chosen', async () => {
    await ok('owner', 'put', '/settings/stock', { deductionPolicy: 'on_delivery', overReceiptTolerancePct: 2, holdOilForQc: true }); const so = await ok('sales', 'post', '/sales-orders', { date: day, customer: ids.cus, warehouse: ids.main, lines: [{ item: ids.fg, qty: 5 }] }); await ok('sales', 'post', `/sales-orders/${so._id}/confirm`); const before = (await level(ids.fg)).onHand;
    const x = await ok('sales', 'post', '/dispatches', { date: day, salesOrder: so._id, vehicleNo: 'Na 3', lines: [{ item: ids.fg, qty: 5 }] }); await ok('fm', 'post', `/dispatches/${x._id}/dispatch`); expect((await level(ids.fg)).onHand).toBe(before); await ok('fm', 'post', `/dispatches/${x._id}/deliver`, { deliveredOn: day, receivedBy: 'Sita' }); expect((await level(ids.fg)).onHand).toBe(before - 5); await reconciled();
  });
  it('restores seed and work in progress when a running batch is cancelled', async () => { const was = (await level(ids.seed)).onHand; const b = await ok('fm', 'post', '/production-batches', { date: day, seedItem: ids.seed, oilItem: ids.oil, cakeItem: ids.cake, rawWarehouse: ids.raw, outputWarehouse: ids.main, runs: [{ machine: ids.m1, seedInputKg: 300 }] }); await ok('fm', 'post', `/production-batches/${b._id}/start`); await ok('fm', 'post', `/production-batches/${b._id}/issue`, { machine: ids.m1, qty: 50 }); expect((await level(ids.seed)).onHand).toBe(was - 350); await ok('fm', 'post', `/production-batches/${b._id}/cancel`, { reason: 'Power failure' }); expect((await level(ids.seed)).onHand).toBe(was); await reconciled(); });
  it('traces a batch from supplier to customer', async () => { const t = await ok('fm', 'get', `/production-batches/${ids.batch}/trace`); expect(t.grns[0].supplier.name).toBe('Seed Supplier'); expect(t.packs).toHaveLength(1); expect(t.dispatches[0].customer.name).toBe('Buyer'); });
});

describe('accounting, payroll and documents', () => {
  it('refuses unbalanced journals and direct posting to control accounts', async () => { const s = await acct('6140'); expect((await call('acc', 'post', '/journals', { date: day, narration: 'x', lines: [{ account: s, debit: 10 }, { account: ids.bank, credit: 9 }] })).status).toBe(400); expect((await call('acc', 'post', '/journals', { date: day, narration: 'x', lines: [{ account: await acct('1300'), debit: 10 }, { account: ids.bank, credit: 10 }] })).status).toBe(400); });
  it('posts small expenses at once and sends large ones for approval', async () => { const c = await acct('6000'); const e = await ok('acc', 'post', '/expenses', { date: day, category: c, description: 'Power', amount: 5000, vatAmount: 650, tdsRate: 1.5, paidFrom: ids.bank }); expect((await ok('acc', 'post', `/expenses/${e._id}/submit`)).record).toMatchObject({ status: 'posted', tdsAmount: 75, total: 5650 }); const f = await ok('acc', 'post', '/expenses', { date: day, category: c, description: 'Big', amount: 50000, paidFrom: ids.bank }); expect((await ok('acc', 'post', `/expenses/${f._id}/submit`)).record.status).toBe('pending'); });
  it('runs payroll through approval and payment', async () => { await ok('acc', 'post', '/employees', { code: 'E1', name: 'Hari', department: 'production', basicSalary: 20000, allowance: 5000, ssfEnrolled: true, status: 'active' }); const p = await ok('acc', 'post', '/payroll-runs', { month: day.slice(0, 7), date: day }); expect(p).toMatchObject({ gross: 25000, ssfEmployee: 2200, ssfEmployer: 4000, net: 22800 }); await ok('acc', 'post', `/payroll-runs/${p._id}/submit`); await approveDoc(p._id); await ok('acc', 'post', `/payroll-runs/${p._id}/pay`, { account: ids.bank, date: day }); expect((await call('acc', 'post', `/payroll-runs/${p._id}/pay`, { account: ids.bank, date: day })).status).toBe(409); });
  it('keeps the trial balance and balance sheet in balance', async () => { const t = (await ok('acc', 'get', '/reports/trial-balance')).rows.at(-1); expect(t.debit).toBe(t.credit); expect(t.closingDr).toBe(t.closingCr); const b = (await ok('acc', 'get', '/reports/balance-sheet')).rows; const v = (n: string) => b.find((r: any) => r.name === n).amount; expect(v('Total assets')).toBe(v('Total liabilities and equity')); await reconciled(); });
  it('renders every report, export and printable document', async () => {
    for (const r of await ok('owner', 'get', '/reports')) { const x: any = { account: ids.bank }; if (r.needs === 'customer') x.party = ids.cus; if (r.needs === 'supplier') x.party = ids.sup; const q = new URLSearchParams(r.needs === 'account' ? { account: ids.bank } : x.party ? { party: x.party } : {}); await ok('owner', 'get', `/reports/${r.key}?${q}`); const e = await call('owner', 'get', `/reports/${r.key}?${q}&format=xlsx`).buffer().parse((s, cb) => { const c: Buffer[] = []; s.on('data', (d: Buffer) => c.push(d)); s.on('end', () => cb(null, Buffer.concat(c))); }); expect(e.body.subarray(0, 2).toString()).toBe('PK'); }
    for (const [t, i] of Object.entries({ 'purchase-order': ids.po, grn: ids.grn, 'purchase-invoice': ids.pi, 'sales-invoice': ids.si, 'delivery-challan': ids.disp, 'receipt-voucher': ids.rv, 'payment-voucher': (await M.Payment.findOne({ kind: 'supplier_payment' })).id, 'production-report': ids.batch, 'batch-report': ids.batch, 'quality-report': ids.qc, quotation: (await ok('sales', 'post', '/quotations', { date: day, customer: ids.cus, lines: [{ item: ids.fg, qty: 1 }] }))._id })) { const r = await call('owner', 'get', `/documents/${t}/${i}`); expect(r.status, t).toBe(200); expect(r.body.subarray(0, 4).toString()).toBe('%PDF'); }
  });
  it('locks closed periods', async () => { await ok('owner', 'put', '/settings/finance', { lockDate: day }); expect((await call('acc', 'post', '/journals', { date: day, narration: 'late', lines: [{ account: await acct('6140'), debit: 10 }, { account: ids.bank, credit: 10 }] })).status).toBe(400); await ok('owner', 'put', '/settings/finance', { lockDate: '' }); });
});

describe('security', () => {
  it('enforces roles on the server', async () => {
    const no: [string, any, string][] = [['dm', 'get', '/suppliers'], ['dm', 'get', '/journals'], ['sales', 'get', '/purchase-orders'], ['sales', 'get', '/reports/profit-loss'], ['fm', 'get', '/payments'], ['fm', 'get', '/users'], ['acc', 'put', '/settings/approval'], ['sales', 'get', '/employees'], ['acc', 'get', '/users'], ['dm', 'get', '/lookups/money-accounts2']]; for (const [w, m, u] of no) expect((await call(w, m, u, m === 'put' ? {} : undefined)).status, `${w} ${u}`).toBeGreaterThanOrEqual(403);
    expect((await request(app).get('/api/items')).status).toBe(401); expect((await ok('fm', 'get', '/employees')).rows[0].basicSalary).toBeUndefined(); expect((await ok('sales', 'get', '/stock-layers')).rows[0].unitCost).toBeUndefined(); expect((await ok('sales', 'get', '/dashboard')).finance).toBeUndefined();
  });
  it('replays a repeated create instead of duplicating it', async () => { const n = await M.Quotation.countDocuments(); const b = { date: day, customer: ids.cus, lines: [{ item: ids.fg, qty: 1 }] }; const h = { 'Idempotency-Key': 'abc' }; const a = await call('sales', 'post', '/quotations', b, h); const c = await call('sales', 'post', '/quotations', b, h); expect(c.body._id).toBe(a.body._id); expect(await M.Quotation.countDocuments()).toBe(n + 1); });
  it('ignores client totals and rejects query operators', async () => { const q = await ok('sales', 'post', '/quotations', { date: day, customer: ids.cus, total: 1, lines: [{ item: ids.fg, qty: 2, amount: 1 }] }); expect(q.total).toBe(768.4); expect((await call('owner', 'get', '/items?category[$ne]=cake')).body.total).toBe(5); });
  it('ends sessions when a user is disabled, and rotates refresh tokens', async () => {
    const l = await request(app).post('/api/auth/login').send({ email: 'dm@test.example', password: PW }); const c = l.headers['set-cookie']; expect((await request(app).post('/api/auth/refresh').set('Cookie', c)).status).toBe(200); await M.RefreshToken.updateMany({ usedAt: { $exists: true } }, { usedAt: new Date(Date.now() - 60000) }); expect((await request(app).post('/api/auth/refresh').set('Cookie', c)).status).toBe(401);
    const u = await M.User.findOne({ email: 'dm@test.example' }); await ok('owner', 'put', `/users/${u.id}`, { name: 'dm', email: u.email, role: String(u.role), isActive: false }); expect((await call('dm', 'get', '/campaigns')).status).toBe(401);
  });
  it('locks an account after five wrong passwords', async () => { const go = (p: string) => request(app).post('/api/auth/login').send({ email: 'fm@test.example', password: p }); for (let i = 0; i < 5; i++) await go('wrong'); expect((await go(PW)).status).toBe(429); });
  it('writes an audit trail with before and after values', async () => { await ok('owner', 'put', `/customers/${ids.cus}`, { code: 'C1', name: 'Buyer Two', type: 'retailer', creditLimit: 5 }); const a = await M.AuditLog.findOne({ entity: 'Customer', action: 'update' }).lean() as any; expect(a.before.name).toBe('Buyer'); expect(a.after.name).toBe('Buyer Two'); });
});
