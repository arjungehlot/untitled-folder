import { Schema } from 'mongoose';
import { define, num, ref, reqDate, reqStr, status, str, sub } from './base.js';
import { lotSchema } from './inventory.js';

export const Machine = define('Machine', {
  code: { ...reqStr, unique: true }, name: reqStr, type: str, manufacturer: str, model: str, capacityKgPerHour: num(), powerKw: num(), installedOn: Date,
  runningHours: num(), downtimeHours: num(), seedInputKg: num(), oilOutputKg: num(), cakeOutputKg: num(),
  serviceIntervalHours: num(), hoursAtLastService: num(), status: status(['operational', 'maintenance', 'breakdown', 'retired']), notes: str,
});
export const Maintenance = define('Maintenance', {
  no: { ...reqStr, unique: true }, machine: ref('Machine', true), date: reqDate, type: status(['preventive', 'corrective', 'breakdown', 'inspection']),
  description: reqStr, partsReplaced: str, performedBy: str, downtimeHours: num(), cost: num(), nextDueDate: Date, status: status(['scheduled', 'completed', 'cancelled']),
}, [[{ machine: 1, date: -1 }]]);
const run = sub({
  machine: ref('Machine', true), shift: str, operator: ref('Employee'), seedInputKg: num(), oilOutputKg: num(), cakeOutputKg: num(),
  runningHours: num(), downtimeHours: num(), downtimeReason: str, wastageKg: num(), oilYieldPct: num(), efficiencyPct: num(),
});
export const ProductionBatch = define('ProductionBatch', {
  batchNo: { ...reqStr, unique: true }, date: reqDate, completedOn: Date, seedItem: ref('Item', true), oilItem: ref('Item', true), cakeItem: ref('Item', true),
  rawWarehouse: ref('Warehouse', true), outputWarehouse: ref('Warehouse', true), supervisor: ref('Employee'), runs: [run], remarks: str,
  status: status(['planned', 'in_progress', 'completed', 'cancelled']), qcStatus: status(['not_due', 'pending', 'passed', 'failed']),
  materialLots: [lotSchema], seedInputKg: num(), oilOutputKg: num(), cakeOutputKg: num(), wastageKg: num(), wastagePct: num(), oilYieldPct: num(),
  runningHours: num(), downtimeHours: num(),
  costs: { material: num(), labour: num(), electricity: num(), maintenance: num(), overhead: num(), total: num() },
  costing: {
    method: str, densityKgPerLitre: num(), oilPricePerKg: num(), cakePricePerKg: num(), oilFurtherCostPerKg: num(), cakeFurtherCostPerKg: num(),
    oilBasis: num(), cakeBasis: num(), oilSharePct: num(), cakeSharePct: num(), oilCost: num(), cakeCost: num(),
    oilCostPerKg: num(), cakeCostPerKg: num(), oilCostPerLitre: num(), oilLitres: num(), oilSalesValue: num(), cakeSalesValue: num(),
    oilMargin: num(), cakeMargin: num(), grossMargin: num(), grossMarginPct: num(),
  },
}, [[{ date: -1 }]]);
export const QualityCheck = define('QualityCheck', {
  no: { ...reqStr, unique: true }, date: reqDate, stage: status(['raw_material', 'bulk_oil', 'finished']), refId: { type: Schema.Types.ObjectId, required: true, index: true },
  refNo: str, batchNo: str, item: ref('Item'), inspector: str, parameters: [sub({ name: str, value: Number, min: Number, max: Number, unit: str, ok: Boolean }, false)],
  appearance: str, result: status(['passed', 'failed']), remarks: str,
});
export const PackSize = define('PackSize', {
  name: { ...reqStr, unique: true }, volumeMl: { type: Number, required: true }, finishedItem: ref('Item', true),
  materials: [sub({ item: ref('Item', true), qtyPerUnit: num(1) })], labourPerUnit: num(), isActive: { type: Boolean, default: true },
});
export const PackagingRun = define('PackagingRun', {
  no: { ...reqStr, unique: true }, date: reqDate, packSize: ref('PackSize', true), productionBatch: ref('ProductionBatch', true), warehouse: ref('Warehouse', true),
  plannedUnits: num(), goodUnits: num(), rejectedUnits: num(), oilLossKg: num(), oilUsedKg: num(), fgBatchNo: str, expiryDate: Date,
  materialsUsed: [sub({ item: ref('Item'), qty: num(), value: num() }, false)],
  costs: { oil: num(), materials: num(), labour: num(), total: num(), perUnit: num() }, remarks: str, status: status(['draft', 'completed', 'cancelled']),
}, [[{ productionBatch: 1 }]]);
