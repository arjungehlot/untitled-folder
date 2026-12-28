import type { Response } from 'express';
import writeXlsx from 'write-excel-file/node';
import { iso } from './date.js';

export interface ExportCol { key: string; label: string; type?: string }
/** "no:Number, date:Date:date, supplier.name:Supplier" */
export const cols = (s: string): ExportCol[] => s.split(',').map((x) => { const [key, label, type] = x.trim().split(':'); return { key, label, type }; });
const pick = (o: any, path: string) => path.split('.').reduce((a, k) => a?.[k], o);
const numeric = new Set(['money', 'qty', 'pct', 'number']);
// Text that a spreadsheet would run as a formula is neutralised.
const safe = (v: string) => (/^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

export async function sendTable(res: Response, format: string, name: string, columns: ExportCol[], rows: any[]) {
  const val = (r: any, c: ExportCol) => { const v = pick(r, c.key); if (v === undefined || v === null || v === '') return null; if (c.type === 'date') return iso(v); if (typeof v === 'number') return v; if (numeric.has(c.type ?? '')) return Number(v); return safe(Array.isArray(v) ? v.join('; ') : String(v).replaceAll('_', c.type === 'status' ? ' ' : '_')); };
  if (format === 'csv') {
    const q = (v: any) => (v === null ? '' : typeof v === 'number' ? String(v) : `"${v.replaceAll('"', '""')}"`);
    res.type('text/csv; charset=utf-8').attachment(`${name}.csv`);
    return void res.send(`\ufeff${[columns.map((c) => q(c.label)).join(','), ...rows.map((r) => columns.map((c) => q(val(r, c))).join(','))].join('\r\n')}`);
  }
  const data: any[] = [columns.map((c) => ({ value: c.label, fontWeight: 'bold', backgroundColor: '#EFF4FF' })),
    ...rows.map((r) => columns.map((c) => { const v = val(r, c); return v === null ? null : { value: v, type: typeof v === 'number' ? Number : String, ...(c.type === 'money' ? { format: '#,##0.00' } : {}), ...(r._style ? { fontWeight: 'bold' } : {}) }; }))];
  const buf = await (writeXlsx as any)(data, { columns: columns.map((c) => ({ width: numeric.has(c.type ?? '') ? 15 : /name|item|party|narration|particular/i.test(c.key) ? 34 : 18 })), stickyRowsCount: 1 }).toBuffer();
  res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').attachment(`${name}.xlsx`).send(buf);
}
