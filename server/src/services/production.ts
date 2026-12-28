import { Employee, Grn, Item, Machine, Maintenance, PackagingRun, PackSize, ProductionBatch, QualityCheck, StockLayer } from '../models/index.js';
import { addDays } from '../utils/date.js';
import { bad, conflict, notFound } from '../utils/errors.js';
import { r2, r3, r4, sum } from '../utils/num.js';
import { ACC, inventoryAcc, post, reverseSource } from './accounting.js';
import { audit, nextNo, notify } from './core.js';
import { issue, receive, restore, setLayerQc, type Lot } from './inventory.js';
import { need } from './purchase.js';
import { getSettings, type Settings } from './settings.js';

const load = async (id: any) => { const b = await ProductionBatch.findById(id); if (!b) throw notFound('Production batch not found'); return b; };

async function checkBatch(b: any) {
  const items = await Item.find({ _id: { $in: [b.seedItem, b.oilItem, b.cakeItem] } }).lean() as any[];
  const cat = (id: any) => items.find((i) => String(i._id) === String(id))?.category;
  if (cat(b.seedItem) !== 'raw_material') throw bad('Seed item must be a raw material');
  if (cat(b.oilItem) !== 'bulk_oil') throw bad('Oil item must be a bulk oil item');
  if (cat(b.cakeItem) !== 'cake') throw bad('Cake item must be a mustard cake item');
  if (!b.runs?.length) throw bad('Add at least one machine');
  const ids = b.runs.map((r: any) => String(r.machine));
  if (new Set(ids).size !== ids.length) throw bad('Each machine can appear once in a batch');
  if (b.runs.some((r: any) => !(r.seedInputKg > 0))) throw bad('Enter the seed quantity for every machine');
  return { ...b, seedInputKg: r3(sum(b.runs as any[], (r) => r.seedInputKg)) };
}
export async function createBatch(b: any) {
  const [d] = await ProductionBatch.create([{ ...(await checkBatch(b)), batchNo: await nextNo('MOB', b.date) }]);
  await audit('create', 'ProductionBatch', d);
  return d;
}
export const updateBatchBody = checkBatch;

async function issueSeed(d: any, qty: number, event: string) {
  const src = { sourceType: 'ProductionBatch', sourceId: d._id, refNo: d.batchNo, date: d.date };
  const out = await issue({ ...src, item: d.seedItem, warehouse: d.rawWarehouse, qty, type: 'production_issue' });
  d.materialLots.push(...out.lots);
  d.costs.material = r2(d.costs.material + out.value);
  await post({ ...src, event, narration: `Seed issued to batch ${d.batchNo}`, lines: [{ code: ACC.wip, debit: out.value }, { code: inventoryAcc(out.category), credit: out.value }] });
}
export async function startBatch(id: string) {
  const d = await load(id); need(d, 'planned');
  const machines = await Machine.find({ _id: { $in: d.runs.map((r: any) => r.machine) } });
  const down = machines.find((m) => m.status !== 'operational');
  if (down) throw bad(`${down.code} is not operational (${down.status})`);
  await issueSeed(d, d.seedInputKg, 'issue-0');
  d.status = 'in_progress'; await d.save();
  await audit('start', 'ProductionBatch', d, { summary: `${d.seedInputKg} kg of seed issued to production` });
  return d;
}
export async function issueMore(id: string, b: { machine: string; qty: number }) {
  const d = await load(id); need(d, 'in_progress');
  const run = d.runs.find((r: any) => String(r.machine) === b.machine);
  if (!run) throw bad('That machine is not part of this batch');
  await issueSeed(d, b.qty, `issue-${d.materialLots.length}`);
  run.seedInputKg = r3(run.seedInputKg + b.qty); d.seedInputKg = r3(d.seedInputKg + b.qty);
  await d.save(); await audit('issue', 'ProductionBatch', d, { summary: `${b.qty} kg more seed issued` });
  return d;
}

/** Joint-cost allocation. Oil gets its rounded share; cake takes the remainder, so the two always add up to the batch cost. */
export function allocateJointCost(p: { totalCost: number; oilKg: number; cakeKg: number; method: string; oilPricePerKg: number; cakePricePerKg: number; oilFurtherCostPerKg: number; cakeFurtherCostPerKg: number; densityKgPerLitre: number }) {
  const oilSalesValue = r2(p.oilKg * p.oilPricePerKg); const cakeSalesValue = r2(p.cakeKg * p.cakePricePerKg);
  let oilBasis = oilSalesValue; let cakeBasis = cakeSalesValue;
  if (p.method === 'weight') { oilBasis = p.oilKg; cakeBasis = p.cakeKg; }
  if (p.method === 'net_realisable_value') {
    oilBasis = Math.max(0, r2(oilSalesValue - p.oilKg * p.oilFurtherCostPerKg)); cakeBasis = Math.max(0, r2(cakeSalesValue - p.cakeKg * p.cakeFurtherCostPerKg));
  }
  const basis = oilBasis + cakeBasis;
  if (!(basis > 0)) throw bad('Costing needs a selling price for oil or cake. Set it in System Settings.');
  const oilCost = r2((p.totalCost * oilBasis) / basis); const cakeCost = r2(p.totalCost - oilCost);
  const per = (c: number, q: number) => (q > 0 ? r4(c / q) : 0);
  const oilSharePct = r2((oilBasis / basis) * 100);
  const grossMargin = r2(oilSalesValue + cakeSalesValue - p.totalCost);
  return {
    method: p.method, densityKgPerLitre: p.densityKgPerLitre, oilPricePerKg: p.oilPricePerKg, cakePricePerKg: p.cakePricePerKg, oilFurtherCostPerKg: p.oilFurtherCostPerKg, cakeFurtherCostPerKg: p.cakeFurtherCostPerKg,
    oilBasis: r2(oilBasis), cakeBasis: r2(cakeBasis), oilSharePct, cakeSharePct: r2(100 - oilSharePct), oilCost, cakeCost,
    oilCostPerKg: per(oilCost, p.oilKg), cakeCostPerKg: per(cakeCost, p.cakeKg), oilLitres: r3(p.oilKg / p.densityKgPerLitre), oilCostPerLitre: r4(per(oilCost, p.oilKg) * p.densityKgPerLitre),
    oilSalesValue, cakeSalesValue, oilMargin: r2(oilSalesValue - oilCost), cakeMargin: r2(cakeSalesValue - cakeCost), grossMargin,
    grossMarginPct: oilSalesValue + cakeSalesValue > 0 ? r2((grossMargin / (oilSalesValue + cakeSalesValue)) * 100) : 0,
  };
}

function compute(d: any, runsIn: any[], machines: any[], s: Settings, prices: any = {}) {
  const runs = d.runs.map((r: any) => {
    const i = runsIn.find((x) => String(x.machine) === String(r.machine));
    if (!i) throw bad('Enter the output for every machine in the batch');
    const m = machines.find((x) => String(x._id) === String(r.machine));
    const wastageKg = r3(r.seedInputKg - i.oilOutputKg - i.cakeOutputKg);
    if (wastageKg < 0) throw bad(`${m.code}: oil and cake (${r3(i.oilOutputKg + i.cakeOutputKg)} kg) weigh more than the seed fed in (${r.seedInputKg} kg)`);
    if (!(i.runningHours > 0)) throw bad(`${m.code}: enter the running hours`);
    if (i.downtimeHours > 0 && !i.downtimeReason) throw bad(`${m.code}: give a reason for the downtime`);
    return { ...i, seedInputKg: r.seedInputKg, wastageKg, oilYieldPct: r2((i.oilOutputKg / r.seedInputKg) * 100), efficiencyPct: m.capacityKgPerHour ? r2((r.seedInputKg / (m.capacityKgPerHour * i.runningHours)) * 100) : 0 };
  });
  const t = (k: string) => r3(sum(runs, (r: any) => r[k]));
  const seed = d.seedInputKg; const oil = t('oilOutputKg'); const cake = t('cakeOutputKg'); const hours = t('runningHours'); const c = s.costing;
  if (!(oil > 0)) throw bad('Enter the oil output');
  const costs: any = {
    material: d.costs.material, labour: r2(seed * c.labourPerKgSeed), electricity: r2(hours * c.electricityPerMachineHour),
    maintenance: r2(hours * c.maintenancePerMachineHour), overhead: r2(seed * c.overheadPerKgSeed),
  };
  costs.total = r2(costs.material + costs.labour + costs.electricity + costs.maintenance + costs.overhead);
  const wastageKg = r3(seed - oil - cake);
  const costing = allocateJointCost({ ...c, ...Object.fromEntries(Object.entries(prices).filter(([, v]) => v !== undefined)), totalCost: costs.total, oilKg: oil, cakeKg: cake });
  return { runs, oilOutputKg: oil, cakeOutputKg: cake, wastageKg, wastagePct: r2((wastageKg / seed) * 100), oilYieldPct: r2((oil / seed) * 100), runningHours: hours, downtimeHours: t('downtimeHours'), costs, costing };
}
export async function previewBatch(id: string, b: any) {
  const d = await load(id); need(d, 'in_progress');
  return compute(d, b.runs, await Machine.find({ _id: { $in: d.runs.map((r: any) => r.machine) } }), await getSettings(), b.prices);
}
export async function completeBatch(id: string, b: any) {
  const d = await load(id); need(d, 'in_progress');
  if (b.completedOn < d.date) throw bad('Completion date cannot be before the batch date');
  const s = await getSettings();
  const machines = await Machine.find({ _id: { $in: d.runs.map((r: any) => r.machine) } });
  const x = compute(d, b.runs, machines, s, b.prices);
  d.runs.forEach((r: any) => { const n = x.runs.find((y: any) => String(y.machine) === String(r.machine)); Object.assign(r, { ...n, machine: r.machine, _id: r._id }); });
  const { runs: _runs, ...rest } = x;
  d.set({ ...rest, completedOn: b.completedOn, remarks: b.remarks ?? d.remarks });
  const src = { sourceType: 'ProductionBatch', sourceId: d._id, refNo: d.batchNo, date: b.completedOn as Date };
  const oilItem = await Item.findById(d.oilItem).lean() as any;
  const hold = s.stock.holdOilForQc;
  await receive({ ...src, item: d.oilItem, warehouse: d.outputWarehouse, qty: d.oilOutputKg, value: d.costing.oilCost, batchNo: d.batchNo, type: 'production_output', qcStatus: hold ? 'pending' : 'released', expiryDate: oilItem.shelfLifeDays ? addDays(src.date, oilItem.shelfLifeDays) : undefined });
  if (d.cakeOutputKg > 0) await receive({ ...src, item: d.cakeItem, warehouse: d.outputWarehouse, qty: d.cakeOutputKg, value: d.costing.cakeCost, batchNo: d.batchNo, type: 'production_output' });
  else if (d.costing.cakeCost) throw bad('Cake output is required');
  const conversion = r2(d.costs.total - d.costs.material);
  await post({ ...src, event: 'convert', narration: `Conversion cost absorbed by batch ${d.batchNo}`, lines: [{ code: ACC.wip, debit: conversion }, { code: ACC.absorbed, credit: conversion }] });
  await post({ ...src, event: 'complete', narration: `Batch ${d.batchNo} completed: joint cost split between oil and cake`, lines: [
    { code: ACC.bulk_oil, debit: d.costing.oilCost }, { code: ACC.cake, debit: d.costing.cakeCost }, { code: ACC.wip, credit: d.costs.total },
  ] });
  for (const m of machines) {
    const r = d.runs.find((y: any) => String(y.machine) === String(m._id));
    m.runningHours = r2(m.runningHours + r.runningHours); m.downtimeHours = r2(m.downtimeHours + r.downtimeHours);
    m.seedInputKg = r3(m.seedInputKg + r.seedInputKg); m.oilOutputKg = r3(m.oilOutputKg + r.oilOutputKg); m.cakeOutputKg = r3(m.cakeOutputKg + r.cakeOutputKg);
    await m.save();
    if (m.serviceIntervalHours && m.runningHours - m.hoursAtLastService >= m.serviceIntervalHours) {
      await notify({ title: `Service due: ${m.code}`, message: `${r2(m.runningHours - m.hoursAtLastService)} running hours since the last service.`, severity: 'warning', permission: 'machines:view', link: `/production/machines/${m._id}`, dedupeKey: `service:${m._id}` });
    }
  }
  d.status = 'completed'; d.qcStatus = hold ? 'pending' : 'not_due';
  await d.save();
  if (hold) await notify({ title: `Quality check due: ${d.batchNo}`, message: `${d.oilOutputKg} kg of oil is on hold until it passes.`, severity: 'info', permission: 'quality:create', link: '/quality' });
  if (d.wastagePct > s.costing.maxWastagePct) await notify({ title: `High wastage in ${d.batchNo}`, message: `${d.wastagePct}% against a limit of ${s.costing.maxWastagePct}%.`, severity: 'critical', permission: 'production:view', link: `/production/batches/${d._id}` });
  await audit('complete', 'ProductionBatch', d);
  return d;
}
export async function cancelBatch(id: string, reason: string) {
  const d = await load(id); need(d, 'planned', 'in_progress');
  if (d.status === 'in_progress') {
    await restore({ sourceType: 'ProductionBatch', sourceId: d._id, refNo: d.batchNo, date: d.date, item: d.seedItem, warehouse: d.rawWarehouse, lots: d.materialLots, type: 'production_issue_reversal' });
    const events = ['issue-0', ...d.materialLots.map((_: any, i: number) => `issue-${i + 1}`)];
    const { JournalEntry } = await import('../models/index.js');
    for (const j of await JournalEntry.find({ sourceType: 'ProductionBatch', sourceId: d._id, event: { $in: events } })) await reverseSource('ProductionBatch', d._id, j.event, reason);
    d.costs.material = 0; d.materialLots = [];
  }
  d.status = 'cancelled'; d.remarks = [d.remarks, `Cancelled: ${reason}`].filter(Boolean).join('\n');
  await d.save(); await audit('cancel', 'ProductionBatch', d, { summary: reason });
  return d;
}

// ---- Quality control
export async function recordQC(b: any) {
  const specs = (await getSettings()).quality[b.stage];
  const parameters = specs.map((p) => {
    const v = b.parameters.find((x: any) => x.name === p.name)?.value;
    if (typeof v !== 'number') throw bad(`Enter a value for ${p.name}`);
    return { ...p, value: v, ok: v >= p.min && v <= p.max };
  });
  const result = parameters.every((p) => p.ok) && !b.rejectAnyway ? 'passed' : 'failed';
  if (b.rejectAnyway && !b.remarks) throw bad('Give a reason for rejecting this lot');
  let refNo = ''; let batchNo = ''; let item: any; let batch: any;
  if (b.stage === 'raw_material') { const g = await Grn.findById(b.refId); if (g?.status !== 'approved') throw bad('Choose an approved goods receipt'); refNo = g.no; batchNo = g.lines[0].batchNo; item = undefined; }
  if (b.stage === 'bulk_oil') { batch = await load(b.refId); need(batch, 'completed'); refNo = batch.batchNo; batchNo = batch.batchNo; item = batch.oilItem; }
  if (b.stage === 'finished') { const r = await PackagingRun.findById(b.refId).populate('packSize'); if (r?.status !== 'completed') throw bad('Choose a completed packaging run'); refNo = r.no; batchNo = r.fgBatchNo; item = r.packSize.finishedItem; }
  const n = await setLayerQc(b.refId, item, result === 'passed' ? 'released' : 'rejected');
  if (!n) throw bad('No stock was found for this reference');
  if (batch) { batch.qcStatus = result; await batch.save(); }
  const [q] = await QualityCheck.create([{ no: await nextNo('QC', b.date), date: b.date, stage: b.stage, refId: b.refId, refNo, batchNo, item, inspector: b.inspector, parameters, appearance: b.appearance, result, remarks: b.remarks }]);
  if (result === 'failed') await notify({ title: `Quality check failed: ${refNo}`, message: 'The stock is on hold and cannot be used or sold.', severity: 'critical', permission: 'quality:view', link: `/quality/${q._id}` });
  await audit('create', 'QualityCheck', q, { summary: result });
  return q;
}

// ---- Packaging
async function packBody(b: any) {
  const [ps, batch] = [await PackSize.findById(b.packSize), await load(b.productionBatch)];
  if (!ps?.isActive) throw bad('Choose an active pack size');
  need(batch, 'completed');
  if (batch.qcStatus === 'pending' || batch.qcStatus === 'failed') throw bad(`Oil from ${batch.batchNo} has not passed quality control`);
  const { costing } = await getSettings();
  const units = (b.goodUnits ?? 0) + (b.rejectedUnits ?? 0) || b.plannedUnits;
  return { ...b, warehouse: b.warehouse ?? batch.outputWarehouse, oilUsedKg: r3((units * ps.volumeMl * costing.densityKgPerLitre) / 1000 + (b.oilLossKg ?? 0)) };
}
export async function createPackaging(b: any) {
  const [d] = await PackagingRun.create([{ ...(await packBody(b)), no: await nextNo('PKG', b.date) }]);
  await audit('create', 'PackagingRun', d);
  return d;
}
export const updatePackBody = packBody;
export async function completePackaging(id: string, b: any) {
  const d = await PackagingRun.findById(id); if (!d) throw notFound(); need(d, 'draft');
  Object.assign(d, await packBody({ packSize: d.packSize, productionBatch: d.productionBatch, warehouse: d.warehouse, plannedUnits: d.plannedUnits, ...b }));
  if (!(d.goodUnits > 0)) throw bad('Enter the number of good units packed');
  const ps = await PackSize.findById(d.packSize).lean() as any; const batch = await load(d.productionBatch);
  const src = { sourceType: 'PackagingRun', sourceId: d._id, refNo: d.no, date: d.date };
  const units = d.goodUnits + d.rejectedUnits;
  const oil = await issue({ ...src, item: batch.oilItem, warehouse: d.warehouse, qty: d.oilUsedKg, batchNo: batch.batchNo, type: 'packaging_issue' });
  let materials = 0; d.materialsUsed = [];
  for (const m of ps.materials) {
    const qty = r3(m.qtyPerUnit * units);
    const o = await issue({ ...src, item: m.item, warehouse: d.warehouse, qty, type: 'packaging_issue' });
    d.materialsUsed.push({ item: m.item, qty, value: o.value }); materials = r2(materials + o.value);
  }
  const labour = r2(ps.labourPerUnit * units); const total = r2(oil.value + materials + labour);
  d.costs = { oil: oil.value, materials, labour, total, perUnit: r4(total / d.goodUnits) };
  const fin = await Item.findById(ps.finishedItem).lean() as any;
  d.fgBatchNo = batch.batchNo; d.expiryDate = fin.shelfLifeDays ? addDays(batch.completedOn, fin.shelfLifeDays) : undefined;
  await receive({ ...src, item: fin._id, warehouse: d.warehouse, qty: d.goodUnits, value: total, batchNo: d.fgBatchNo, expiryDate: d.expiryDate, type: 'packaging_output' });
  await post({ ...src, narration: `Packed ${d.goodUnits} x ${ps.name} from ${batch.batchNo}`, lines: [
    { code: ACC.finished, debit: total }, { code: ACC.bulk_oil, credit: oil.value }, { code: ACC.packaging, credit: materials }, { code: ACC.absorbed, credit: labour },
  ] });
  d.status = 'completed'; await d.save(); await audit('complete', 'PackagingRun', d);
  return d;
}

// ---- Machines
export async function saveMaintenance(d: any, was?: string) {
  if (d.status !== 'completed' || was === 'completed') return;
  const m = await Machine.findById(d.machine);
  m.downtimeHours = r2(m.downtimeHours + d.downtimeHours);
  if (d.type === 'preventive' || d.type === 'corrective') m.hoursAtLastService = m.runningHours;
  if (m.status !== 'retired') m.status = 'operational';
  await m.save();
}

/** Seed lot to finished goods and customer, for one production batch. */
export async function traceBatch(id: string) {
  const { Dispatch } = await import('../models/index.js');
  const b = await load(id);
  const layers = await StockLayer.find({ _id: { $in: b.materialLots.map((l: Lot) => l.layer) } }).lean() as any[];
  const grns = await Grn.find({ _id: { $in: layers.map((l) => l.sourceId) } }).populate('supplier', 'name code').select('no date supplier').lean();
  const packs = await PackagingRun.find({ productionBatch: b._id, status: 'completed' }).populate('packSize', 'name').lean();
  const dispatches = await Dispatch.find({ 'lines.lots.batchNo': b.batchNo, status: { $ne: 'cancelled' } }).populate('customer', 'name').populate('lines.item', 'name').lean() as any[];
  return { grns, packs, dispatches: dispatches.map((d) => ({ _id: d._id, no: d.no, date: d.date, customer: d.customer, lines: d.lines.flatMap((l: any) => l.lots.filter((x: any) => x.batchNo === b.batchNo).map((x: any) => ({ item: l.item?.name, qty: x.qty }))) })) };
}
export const maintenanceNo = (d: Date) => nextNo('MNT', d);
export { Employee, Maintenance, conflict };
