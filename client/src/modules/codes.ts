/** Rules for the codes the app writes by itself, one for each kind of record that has a code. */
export interface CodeRule { /** Start of the code, for example RM. */ prefix: string; width?: number; /** Tried first, for example the bottle size taken from the name. */ guess?: string; /** Plain account numbers: the range to stay in. */ range?: [number, number]; /** Shown under the field. */ note: string }
const CATEGORY: Record<string, string> = { raw_material: 'RM', packaging: 'PK', bulk_oil: 'BO', cake: 'CK', finished: 'FG' };
const ACCOUNT: Record<string, [number, number]> = { asset: [1000, 1999], liability: [2000, 2999], equity: [3000, 3999], income: [4000, 4999], expense: [6000, 6999] };
const MACHINE: [RegExp, string][] = [[/filter/i, 'FLT'], [/expel|press|crush/i, 'EXP'], [/fill|pack|cap|label|seal/i, 'PKM'], [/boil/i, 'BLR'], [/clean|siev|grad/i, 'CLN'], [/pump/i, 'PMP'], [/tank/i, 'TNK']];
/** Reads a size such as "750 ML" or "1.5 Litre" from a name, in millilitres. */
function sizeOf(name = '') { const m = /(\d+(?:\.\d+)?)\s*(ml|millilit\w*|l|lt|ltr|lit\w*)\b/i.exec(name); if (!m) return undefined; const n = Number(m[1]) * (/^m/i.test(m[2]) ? 1 : 1000); return n >= 100 ? String(Math.round(n)) : undefined; }
const place = (name = '') => name.toUpperCase().split(/[^A-Z0-9]+/).filter((w) => w && !['THE', 'NEW', 'WAREHOUSE', 'STORE', 'GODOWN'].includes(w))[0]?.slice(0, 8);
export const CODES: Record<string, (v: any) => CodeRule> = {
  items: (v) => { const p = CATEGORY[v.category] ?? 'IT'; const size = ['packaging', 'finished'].includes(v.category) ? sizeOf(v.name) : undefined; return { prefix: p, guess: size && `${p}-${size}`, note: size ? 'From the category and size' : 'From the category' }; },
  suppliers: () => ({ prefix: 'SUP', note: 'Next supplier number' }), customers: () => ({ prefix: 'CUS', width: 4, note: 'Next customer number' }), employees: () => ({ prefix: 'EMP', note: 'Next employee number' }),
  warehouses: (v) => { const w = place(v.name); return { prefix: 'WH', guess: w && `WH-${w}`, note: w ? 'From the name' : 'Follows the name' }; },
  machines: (v) => ({ prefix: MACHINE.find(([r]) => r.test(`${v.type ?? ''} ${v.name ?? ''}`))?.[1] ?? (v.type ? 'MCH' : 'EXP'), note: 'From the type' }),
  accounts: (v) => { const cash = v.type === 'asset' && (v.isCash || v.isBank); return { prefix: '', range: cash ? [1000, 1099] : ACCOUNT[v.type] ?? [9000, 9999], note: cash ? 'Next cash and bank number' : 'Next number for this type' }; },
};
/** The next free code. It never repeats one that is already used. */
export function nextCode(used: string[], r: CodeRule): string {
  const taken = new Set(used.map((c) => c.toUpperCase())); if (r.guess && !taken.has(r.guess)) return r.guess;
  if (r.range) { const [lo, hi] = r.range; const top = Math.max(lo - 10, ...used.map(Number).filter((n) => n >= lo && n <= hi)); let n = Math.floor(top / 10) * 10 + 10; if (n > hi) { n = lo; while (n < hi && taken.has(String(n))) n++; } return String(n); }
  // Codes made from a size, such as FG-1000, are not part of the running number.
  const w = r.width ?? 3; const nums = used.map((c) => new RegExp(`^${r.prefix}-(\\d{${w}})$`, 'i').exec(c)?.[1]).filter((n) => n && !(['FG', 'PK'].includes(r.prefix) && !n.startsWith('0'))).map(Number); let n = Math.max(0, ...nums) + 1; const make = () => `${r.prefix}-${String(n).padStart(w, '0')}`; while (taken.has(make())) n++; return make();
}
/** The usual unit for each item category. */
export const UNIT: Record<string, string> = { raw_material: 'KG', packaging: 'PCS', bulk_oil: 'KG', cake: 'KG', finished: 'PCS' };
