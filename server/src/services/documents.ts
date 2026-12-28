import PDFDocument from 'pdfkit';
import { Dispatch, Grn, Payment, ProductionBatch, PurchaseInvoice, PurchaseOrder, QualityCheck, Quotation, SalesInvoice } from '../models/index.js';
import { iso, toBS } from '../utils/date.js';
import { notFound } from '../utils/errors.js';
import { amountInWords, money } from '../utils/num.js';
import { getSettings, type Settings } from './settings.js';
import { traceBatch } from './production.js';

interface Table { title?: string; cols: { label: string; w: number; right?: boolean }[]; rows: (string | number)[][] }
interface Doc { title: string; no: string; sub?: string; left: [string, string][]; right: [string, string][]; tables: Table[]; totals?: [string, string][]; words?: string; notes?: string[]; signs: string[]; watermark?: string }
const d2 = (d: any) => (d ? `${iso(d)} (${toBS(d)} BS)` : '-');
const addr = (p: any) => [p?.address?.line, p?.address?.city, p?.address?.district].filter(Boolean).join(', ') || '-';
const q = (n: number) => (n ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 3 });
const label = (s: string) => (s ?? '').replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase());
const mark = (s: string) => (s === 'draft' || s === 'cancelled' || s === 'pending' || s === 'rejected' ? s.toUpperCase() : undefined);

const tradeTable = (lines: any[]): Table => ({
  cols: [{ label: 'S.N.', w: 28 }, { label: 'Description', w: 195 }, { label: 'Qty', w: 55, right: true }, { label: 'Unit', w: 35 }, { label: 'Rate', w: 60, right: true }, { label: 'Disc. %', w: 45, right: true }, { label: 'Amount', w: 97, right: true }],
  rows: lines.map((l, i) => [i + 1, `${l.item?.name ?? ''}${l.taxable ? '' : ' (non-taxable)'}`, q(l.qty), l.item?.uom ?? '', money(l.rate), q(l.discountPct), money(l.amount)]),
});
const tradeTotals = (d: any): [string, string][] => [['Gross amount', money(d.subTotal)], ['Discount', money(d.discountTotal)], ['Non-taxable amount', money(d.nonTaxableAmount)], ['Taxable amount', money(d.taxableAmount)], [`VAT ${d.vatRate}%`, money(d.vatAmount)], ['Grand total (NPR)', money(d.total)]];
const party = (who: string, p: any): [string, string][] => [[who, p?.name ?? '-'], ['Address', addr(p)], ['PAN / VAT no.', p?.panNo || '-'], ['Phone', p?.phone || '-']];
const load = async (M: any, id: string, pop: string[]) => { let x = M.findById(id); for (const p of pop) x = x.populate(p); const d = await x.lean(); if (!d) throw notFound(); return d as any; };

type Builder = { perm: string; build: (id: string, s: Settings) => Promise<Doc> };
export const DOCUMENTS: Record<string, Builder> = {
  'purchase-order': { perm: 'purchases:view', build: async (id) => { const d = await load(PurchaseOrder, id, ['supplier', 'lines.item', 'warehouse']); return { title: 'Purchase Order', no: d.no, watermark: mark(d.status), left: party('Supplier', d.supplier), right: [['Date', d2(d.date)], ['Expected by', d2(d.expectedDate)], ['Deliver to', d.warehouse?.name], ['Status', label(d.status)]], tables: [tradeTable(d.lines)], totals: tradeTotals(d), words: amountInWords(d.total), notes: d.terms ? [`Terms: ${d.terms}`] : [], signs: ['Prepared by', 'Approved by', 'Supplier acceptance'] }; } },
  grn: { perm: 'grn:view', build: async (id) => { const d = await load(Grn, id, ['supplier', 'purchaseOrder', 'lines.item', 'warehouse']); return { title: 'Goods Receipt Note', no: d.no, watermark: mark(d.status), left: party('Supplier', d.supplier), right: [['Date', d2(d.date)], ['Purchase order', d.purchaseOrder?.no], ['Challan / vehicle', `${d.challanNo || '-'} / ${d.vehicleNo || '-'}`], ['Received at', d.warehouse?.name]],
    tables: [{ cols: [{ label: 'S.N.', w: 28 }, { label: 'Item', w: 128 }, { label: 'Batch', w: 95 }, { label: 'Received', w: 58, right: true }, { label: 'Rejected', w: 57, right: true }, { label: 'Accepted', w: 58, right: true }, { label: 'Unit', w: 34 }, { label: 'Moisture %', w: 57, right: true }], rows: d.lines.map((l: any, i: number) => [i + 1, l.item?.name, l.batchNo, q(l.receivedQty), q(l.rejectedQty), q(l.acceptedQty), l.item?.uom, l.moisturePct ?? '-']) }], notes: d.remarks ? [`Remarks: ${d.remarks}`] : [], signs: ['Received by (store)', 'Checked by (quality)', 'Approved by'] }; } },
  'purchase-invoice': { perm: 'purchases:view', build: async (id) => { const d = await load(PurchaseInvoice, id, ['supplier', 'grn', 'lines.item']); return { title: 'Purchase Invoice Record', no: d.no, watermark: mark(d.status), left: party('Supplier', d.supplier), right: [['Supplier invoice', d.supplierInvoiceNo], ['Invoice date', d2(d.date)], ['Due date', d2(d.dueDate)], ['Goods receipt', d.grn?.no]], tables: [tradeTable(d.lines)], totals: [...tradeTotals(d), ['Balance due', money(d.balance)]], words: amountInWords(d.total), signs: ['Prepared by', 'Verified by', 'Approved by'] }; } },
  quotation: { perm: 'sales:view', build: async (id) => { const d = await load(Quotation, id, ['customer', 'lines.item']); return { title: 'Quotation', no: d.no, left: party('Customer', d.customer), right: [['Date', d2(d.date)], ['Valid until', d2(d.validUntil)], ['Status', label(d.status)]], tables: [tradeTable(d.lines)], totals: tradeTotals(d), words: amountInWords(d.total), notes: d.terms ? [`Terms: ${d.terms}`] : [], signs: ['Prepared by', 'Authorised signature'] }; } },
  'sales-invoice': { perm: 'invoices:view', build: async (id) => {
    const d = await load(SalesInvoice, id, ['customer', 'salesOrder', 'lines.item']); let sub = 'Original';
    if (d.status !== 'draft') { await SalesInvoice.updateOne({ _id: id }, { $inc: { printCount: 1 } }, { timestamps: false }); if (d.printCount > 0) sub = `Copy of original (${d.printCount})`; }
    return { title: 'Tax Invoice', sub, no: d.no, watermark: mark(d.status), left: [['Buyer', d.buyerName], ['Address', addr(d.customer)], ['PAN / VAT no.', d.buyerPan || '-'], ['Phone', d.customer?.phone || '-']], right: [['Invoice date', d2(d.date)], ['Due date', d2(d.dueDate)], ['Sales order', d.salesOrder?.no], ['Payment', label(d.status)]], tables: [tradeTable(d.lines)], totals: tradeTotals(d), words: amountInWords(d.total), notes: ['Goods once sold are accepted back only as per company policy.', 'Generated by the internal ERP. Not transmitted to IRD / CBMS.'], signs: ['Received by', 'Authorised signature'] };
  } },
  'delivery-challan': { perm: 'dispatch:view', build: async (id) => { const d = await load(Dispatch, id, ['customer', 'salesOrder', 'lines.item', 'warehouse']); return { title: 'Delivery Challan', no: d.no, watermark: mark(d.status), left: [['Deliver to', d.customer?.name], ['Address', d.deliveryAddress || '-'], ['Phone', d.customer?.phone || '-'], ['Received by', d.receivedBy || '-']], right: [['Date', d2(d.date)], ['Sales order', d.salesOrder?.no], ['Vehicle', d.vehicleNo || '-'], ['Driver', `${d.driverName || '-'} ${d.driverPhone || ''}`]],
    tables: [{ cols: [{ label: 'S.N.', w: 28 }, { label: 'Product', w: 217 }, { label: 'Batch numbers', w: 150 }, { label: 'Qty', w: 70, right: true }, { label: 'Unit', w: 50 }], rows: d.lines.map((l: any, i: number) => [i + 1, l.item?.name, [...new Set((l.lots ?? []).map((x: any) => x.batchNo))].join(', ') || '-', q(l.qty), l.item?.uom]) }], notes: ['Please check quantity and seal condition on receipt.'], signs: ['Dispatched by', 'Driver', 'Received in good condition'] }; } },
  'payment-voucher': { perm: 'payments:view', build: async (id) => voucher(id, 'supplier') },
  'receipt-voucher': { perm: 'payments:view', build: async (id) => voucher(id, 'customer') },
  'production-report': { perm: 'production:view', build: async (id) => { const d = await batch(id); return { title: 'Production Report', no: d.batchNo, watermark: mark(d.status), left: batchLeft(d), right: batchRight(d), tables: [runsTable(d)], notes: [d.remarks ? `Remarks: ${d.remarks}` : '', `Batch totals: ${q(d.runningHours)} running hours, ${q(d.downtimeHours)} downtime hours.`].filter(Boolean), signs: ['Machine operator', 'Production supervisor', 'Factory manager'] }; } },
  'batch-report': { perm: 'costing:view', build: async (id) => {
    const d = await batch(id); const t = await traceBatch(id); const c = d.costing ?? {}; const k = d.costs ?? {}; const two = (rows: any[], a: string, b: string): Table => ({ title: a, cols: [{ label: a, w: 365 }, { label: b, w: 150, right: true }], rows });
    return { title: 'Batch Costing Report', no: d.batchNo, watermark: mark(d.status), left: batchLeft(d), right: batchRight(d), tables: [
      two([['Mustard seed (FIFO)', money(k.material)], ['Labour', money(k.labour)], ['Electricity', money(k.electricity)], ['Machine maintenance', money(k.maintenance)], ['Factory overhead', money(k.overhead)], ['Total batch cost', money(k.total)]], 'Batch cost', 'NPR'),
      { title: `Joint cost allocation (${label(c.method)})`, cols: [{ label: 'Measure', w: 215 }, { label: 'Mustard oil', w: 150, right: true }, { label: 'Mustard cake', w: 150, right: true }], rows: [['Output (kg)', q(d.oilOutputKg), q(d.cakeOutputKg)], ['Selling price used (per kg)', money(c.oilPricePerKg ?? 0), money(c.cakePricePerKg ?? 0)], ['Sales value', money(c.oilSalesValue ?? 0), money(c.cakeSalesValue ?? 0)], ['Share of cost', `${c.oilSharePct ?? 0}%`, `${c.cakeSharePct ?? 0}%`], ['Allocated cost', money(c.oilCost ?? 0), money(c.cakeCost ?? 0)], ['Cost per kg', money(c.oilCostPerKg ?? 0), money(c.cakeCostPerKg ?? 0)], ['Cost per litre', money(c.oilCostPerLitre ?? 0), '-'], ['Expected margin', money(c.oilMargin ?? 0), money(c.cakeMargin ?? 0)]] },
      { title: 'Traceability', cols: [{ label: 'Stage', w: 100 }, { label: 'Reference', w: 165 }, { label: 'Detail', w: 250 }], rows: [...t.grns.map((g: any) => ['Seed receipt', g.no, g.supplier?.name]), ...t.packs.map((p: any) => ['Packaging', p.no, `${q(p.goodUnits)} x ${p.packSize?.name}`]), ...t.dispatches.map((x: any) => ['Dispatch', x.no, x.customer?.name])] },
    ], signs: ['Prepared by', 'Accountant', 'Factory manager'] }; } },
  'quality-report': { perm: 'quality:view', build: async (id) => { const d = await load(QualityCheck, id, ['item']); return { title: 'Quality Test Report', no: d.no, left: [['Reference', d.refNo], ['Batch', d.batchNo || '-'], ['Product', d.item?.name ?? 'Incoming material'], ['Stage', label(d.stage)]], right: [['Date', d2(d.date)], ['Inspector', d.inspector || '-'], ['Appearance', d.appearance || '-'], ['Result', d.result.toUpperCase()]],
    tables: [{ cols: [{ label: 'Parameter', w: 175 }, { label: 'Result', w: 80, right: true }, { label: 'Minimum', w: 75, right: true }, { label: 'Maximum', w: 75, right: true }, { label: 'Unit', w: 65 }, { label: 'Status', w: 45 }], rows: d.parameters.map((p: any) => [p.name, p.value, p.min, p.max, p.unit || '-', p.ok ? 'Pass' : 'Fail']) }], notes: [d.remarks ? `Remarks: ${d.remarks}` : '', 'Internal test record. This is not a certificate from DFTQC or any other authority.'].filter(Boolean), signs: ['Tested by', 'Quality in-charge'] }; } },
};
const batch = (id: string) => load(ProductionBatch, id, ['seedItem', 'supervisor', 'runs.machine', 'runs.operator']);
const batchLeft = (d: any): [string, string][] => [['Seed', d.seedItem?.name], ['Seed input', `${q(d.seedInputKg)} kg`], ['Oil output', `${q(d.oilOutputKg)} kg (${d.oilYieldPct}%)`], ['Cake output', `${q(d.cakeOutputKg)} kg`]];
const batchRight = (d: any): [string, string][] => [['Batch date', d2(d.date)], ['Completed', d2(d.completedOn)], ['Wastage', `${q(d.wastageKg)} kg (${d.wastagePct}%)`], ['Supervisor / QC', `${d.supervisor?.name ?? '-'} / ${label(d.qcStatus)}`]];
const runsTable = (d: any): Table => ({ title: 'Machine-wise production', cols: [{ label: 'Machine', w: 70 }, { label: 'Seed kg', w: 62, right: true }, { label: 'Oil kg', w: 58, right: true }, { label: 'Cake kg', w: 62, right: true }, { label: 'Waste kg', w: 58, right: true }, { label: 'Yield %', w: 48, right: true }, { label: 'Run h', w: 45, right: true }, { label: 'Down h', w: 45, right: true }, { label: 'Effic. %', w: 67, right: true }], rows: d.runs.map((r: any) => [r.machine?.code, q(r.seedInputKg), q(r.oilOutputKg), q(r.cakeOutputKg), q(r.wastageKg), q(r.oilYieldPct), q(r.runningHours), q(r.downtimeHours), q(r.efficiencyPct)]) });
async function voucher(id: string, side: 'supplier' | 'customer'): Promise<Doc> {
  const d = await load(Payment, id, ['supplier', 'customer', 'account']); if (!d[side]) throw notFound();
  return { title: side === 'supplier' ? 'Payment Voucher' : 'Receipt Voucher', no: d.no, watermark: mark(d.status), left: party(side === 'supplier' ? 'Paid to' : 'Received from', d[side]), right: [['Date', d2(d.date)], ['Method', label(d.method)], [side === 'supplier' ? 'Paid from' : 'Deposited to', d.account?.name], ['Reference', d.reference || '-']],
    tables: [{ cols: [{ label: 'Settled against', w: 365 }, { label: 'Amount (NPR)', w: 150, right: true }], rows: [...d.allocations.map((a: any) => [`Invoice ${a.invoiceNo}`, money(a.amount)]), ...(d.unallocated ? [['Advance / on account', money(d.unallocated)]] : [])] }], totals: [['TDS withheld', money(d.tdsAmount)], [side === 'supplier' ? 'Amount paid (NPR)' : 'Amount received (NPR)', money(d.amount)]], words: amountInWords(d.amount), notes: d.notes ? [d.notes] : [], signs: side === 'supplier' ? ['Prepared by', 'Approved by', 'Received by'] : ['Received by', 'Authorised signature'] };
}

const BLUE = '#1d4ed8'; const NAVY = '#0f172a'; const GREY = '#64748b'; const LINE = '#cbd5e1';
export async function renderPdf(type: string, id: string) {
  const s = await getSettings(); const d = await DOCUMENTS[type].build(id, s);
  const pdf = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true, info: { Title: `${d.title} ${d.no}`, Author: s.company.name } });
  const done = new Promise<Buffer>((res, rej) => { const c: Buffer[] = []; pdf.on('data', (x: Buffer) => c.push(x)); pdf.on('end', () => res(Buffer.concat(c))); pdf.on('error', rej); });
  const L = 40; const W = 515; const B = 790;
  const room = (h: number) => { if (pdf.y + h > B) { pdf.addPage(); pdf.y = 40; } };
  pdf.font('Helvetica-Bold').fontSize(15).fillColor(NAVY).text(s.company.name, L, 40, { width: 330 });
  pdf.font('Helvetica').fontSize(8.5).fillColor(GREY).text(s.company.brand, { width: 330 }).text(s.company.address, { width: 330 }).text([s.company.phone, s.company.email].filter(Boolean).join('  |  ') || ' ', { width: 330 }).text(`PAN / VAT no.: ${s.company.panNo || 'not set'}`, { width: 330 });
  const headEnd = pdf.y;
  pdf.font('Helvetica-Bold').fontSize(14).fillColor(BLUE).text(d.title.toUpperCase(), 375, 40, { width: 180, align: 'right' });
  pdf.fontSize(10).fillColor(NAVY).text(d.no, 375, pdf.y + 2, { width: 180, align: 'right' }); if (d.sub) pdf.font('Helvetica').fontSize(8).fillColor(GREY).text(d.sub, 375, pdf.y + 1, { width: 180, align: 'right' });
  let y = Math.max(headEnd, pdf.y) + 8; pdf.moveTo(L, y).lineTo(L + W, y).lineWidth(1.2).strokeColor(BLUE).stroke(); y += 10;
  const kv = (rows: [string, string][], x: number) => { let yy = y; for (const [k, v] of rows) { pdf.font('Helvetica').fontSize(8.5).fillColor(GREY).text(k, x, yy, { width: 78 }); const a = pdf.y; pdf.font('Helvetica-Bold').fillColor(NAVY).text(String(v ?? '-'), x + 80, yy, { width: 168 }); yy = Math.max(a, pdf.y) + 3; } return yy; };
  pdf.y = Math.max(kv(d.left, L), kv(d.right, L + 262)) + 8;
  for (const t of d.tables) {
    if (!t.rows.length) continue;
    const head = () => { const h = 18; pdf.rect(L, pdf.y, W, h).fill('#eff4ff'); let x = L; const yy = pdf.y; for (const c of t.cols) { pdf.font('Helvetica-Bold').fontSize(8).fillColor(NAVY).text(c.label, x + 4, yy + 5, { width: c.w - 8, align: c.right ? 'right' : 'left', lineBreak: false }); x += c.w; } pdf.y = yy + h; };
    room(60); if (t.title) { pdf.font('Helvetica-Bold').fontSize(9.5).fillColor(NAVY).text(t.title, L, pdf.y); pdf.y += 4; } head();
    for (const r of t.rows) {
      pdf.font('Helvetica').fontSize(8.5); const h = Math.max(...r.map((c, i) => pdf.heightOfString(String(c ?? ''), { width: t.cols[i].w - 8 }))) + 8;
      if (pdf.y + h > B) { pdf.addPage(); pdf.y = 40; head(); }
      const yy = pdf.y; let x = L; r.forEach((c, i) => { pdf.font('Helvetica').fontSize(8.5).fillColor(NAVY).text(String(c ?? ''), x + 4, yy + 4, { width: t.cols[i].w - 8, align: t.cols[i].right ? 'right' : 'left' }); x += t.cols[i].w; });
      pdf.moveTo(L, yy + h).lineTo(L + W, yy + h).lineWidth(0.5).strokeColor(LINE).stroke(); pdf.y = yy + h;
    }
    pdf.y += 10;
  }
  if (d.totals) { room(d.totals.length * 15 + 10); d.totals.forEach(([k, v], i) => { const last = /total \(|\(NPR\)/.test(k); const yy = pdf.y; if (last) pdf.rect(L + 285, yy - 2, 230, 16).fill('#eff4ff'); pdf.font(last ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).fillColor(NAVY).text(k, L + 290, yy + 1, { width: 120 }).text(v, L + 410, yy + 1, { width: 101, align: 'right' }); pdf.y = yy + 15; void i; }); pdf.y += 6; }
  if (d.words) { room(30); pdf.font('Helvetica-Bold').fontSize(8.5).fillColor(NAVY).text(`In words: ${d.words}`, L, pdf.y, { width: W }); pdf.y += 6; }
  for (const n of d.notes ?? []) { room(24); pdf.font('Helvetica').fontSize(8.5).fillColor(GREY).text(n, L, pdf.y, { width: W }); pdf.y += 3; }
  room(70); const sy = pdf.y + 45; const sw = W / d.signs.length;
  d.signs.forEach((x, i) => { pdf.moveTo(L + i * sw + 10, sy).lineTo(L + (i + 1) * sw - 10, sy).lineWidth(0.7).strokeColor(GREY).stroke(); pdf.font('Helvetica').fontSize(8.5).fillColor(GREY).text(x, L + i * sw, sy + 4, { width: sw, align: 'center' }); });
  const n = pdf.bufferedPageRange().count;
  for (let i = 0; i < n; i++) {
    pdf.switchToPage(i); pdf.page.margins.bottom = 0;
    if (d.watermark) { pdf.save().rotate(-35, { origin: [297, 420] }).opacity(0.09).font('Helvetica-Bold').fontSize(80).fillColor('#b91c1c').text(d.watermark, 0, 380, { width: 595, align: 'center', lineBreak: false }).restore(); }
    pdf.font('Helvetica').fontSize(7.5).fillColor(GREY).text(`${d.title} ${d.no}   |   Page ${i + 1} of ${n}`, L, 812, { width: W, align: 'center', lineBreak: false });
  }
  pdf.end();
  return { buffer: await done, filename: `${d.no.replace(/[^\w-]/g, '_')}.pdf` };
}
