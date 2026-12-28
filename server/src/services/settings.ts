import { Setting } from '../models/index.js';

export const DEFAULT_SETTINGS = {
  company: {
    name: 'Himalaya Food Industry Pvt. Ltd.', brand: 'Himalaya Pure Oil', address: 'Janakpur, Dhanusha, Madhesh Province, Nepal',
    phone: '', email: '', panNo: '', currency: 'NPR',
  },
  tax: { vatRate: 13, defaultTdsRate: 1.5 },
  costing: {
    method: 'sales_value' as 'sales_value' | 'net_realisable_value' | 'weight', densityKgPerLitre: 0.91,
    oilPricePerKg: 355, cakePricePerKg: 48, oilFurtherCostPerKg: 12, cakeFurtherCostPerKg: 1,
    labourPerKgSeed: 1.8, overheadPerKgSeed: 0.9, electricityPerMachineHour: 260, maintenancePerMachineHour: 60,
    expectedOilYieldPct: 36, maxWastagePct: 5,
  },
  stock: { deductionPolicy: 'on_dispatch' as 'on_dispatch' | 'on_delivery', overReceiptTolerancePct: 2, holdOilForQc: true },
  sales: { maxDiscountPct: 5, invoicePolicy: 'ordered' as 'ordered' | 'dispatched', enforceCreditLimit: true, quotationValidDays: 15 },
  approval: { purchaseOrderAbove: 100000, expenseAbove: 10000, supplierPaymentAbove: 100000, adjustmentAbove: 5000 },
  payroll: { ssfEmployeePct: 11, ssfEmployerPct: 20, daysPerMonth: 30 },
  finance: { lockDate: '' },
  // Starting limits. Confirm them against the current DFTQC / Nepal Standard before relying on them.
  quality: {
    raw_material: [
      { name: 'Moisture', unit: '%', min: 0, max: 8 }, { name: 'Foreign matter', unit: '%', min: 0, max: 2 }, { name: 'Oil content', unit: '%', min: 35, max: 48 },
    ],
    bulk_oil: [
      { name: 'Acid value', unit: 'mg KOH/g', min: 0, max: 6 }, { name: 'Moisture', unit: '%', min: 0, max: 0.25 },
      { name: 'Refractive index at 40 C', unit: '', min: 1.4646, max: 1.4662 }, { name: 'Iodine value', unit: '', min: 96, max: 112 },
    ],
    finished: [
      { name: 'Net volume', unit: '% of label', min: 99, max: 102 }, { name: 'Leak test failures', unit: 'pcs', min: 0, max: 0 },
    ],
  } as Record<string, { name: string; unit: string; min: number; max: number }[]>,
};
export type Settings = typeof DEFAULT_SETTINGS;

export async function getSettings(): Promise<Settings> {
  const rows = await Setting.find().lean();
  const out: any = structuredClone(DEFAULT_SETTINGS);
  for (const r of rows as any[]) if (out[r.key]) Object.assign(out[r.key], r.value);
  return out;
}
