import { Item } from '../models/index.js';
import { bad } from '../utils/errors.js';
import { r2, r3, sum } from '../utils/num.js';
import { getSettings } from './settings.js';

/** Single source of truth for line amounts, discount and VAT. The client only ever sends item, quantity, rate and discount. */
export async function priceLines(input: any[], opts: { side: 'purchase' | 'sale'; vatRate?: number }) {
  if (!input?.length) throw bad('Add at least one item');
  const vatRate = opts.vatRate ?? (await getSettings()).tax.vatRate;
  const items = await Item.find({ _id: { $in: input.map((l) => l.item) } }).lean() as any[];
  const seen = new Set<string>();
  const lines = input.map((l) => {
    const it = items.find((x) => String(x._id) === String(l.item));
    if (!it) throw bad('One of the items no longer exists');
    if (!it.isActive) throw bad(`${it.name} is inactive`);
    if (seen.has(String(l.item))) throw bad(`${it.name} appears twice. Combine it into one line.`);
    seen.add(String(l.item));
    if (it.uom === 'PCS' && !Number.isInteger(l.qty)) throw bad(`${it.name} is counted in pieces, so its quantity must be a whole number`);
    const rate = l.rate ?? (opts.side === 'sale' ? it.sellingPrice : it.purchaseRate);
    const taxable = l.taxable ?? it.taxable;
    return { ...calcLine(l.qty, rate, l.discountPct ?? 0, taxable, vatRate), item: it._id, description: l.description };
  });
  return { lines, ...totalLines(lines, vatRate) };
}
export function calcLine(qty: number, rate: number, discountPct: number, taxable: boolean, vatRate: number) {
  const gross = r2(qty * rate);
  const discount = r2((gross * discountPct) / 100);
  const amount = r2(gross - discount);
  return { qty: r3(qty), rate, discountPct, taxable, gross, discount, amount, vat: taxable ? r2((amount * vatRate) / 100) : 0 };
}
export function totalLines(lines: any[], vatRate: number) {
  const taxableAmount = r2(sum(lines.filter((l) => l.taxable), (l) => l.amount));
  const nonTaxableAmount = r2(sum(lines.filter((l) => !l.taxable), (l) => l.amount));
  const vatAmount = r2(sum(lines, (l) => l.vat));
  return {
    subTotal: r2(sum(lines, (l) => l.gross)), discountTotal: r2(sum(lines, (l) => l.discount)), taxableAmount, nonTaxableAmount, vatRate, vatAmount,
    total: r2(taxableAmount + nonTaxableAmount + vatAmount),
  };
}
