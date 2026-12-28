import { Badge } from '@/components/ui';
import { adDate, bs, dateTime, get, money, qty, title } from '@/lib/utils';

export type CellType = 'text' | 'money' | 'qty' | 'pct' | 'date' | 'datetime' | 'status' | 'bool' | 'title';
export const isNumeric = (t?: CellType) => t === 'money' || t === 'qty' || t === 'pct';
export function Cell({ row, name, type }: { row: any; name: string; type?: CellType }) {
  const v = get(row, name);
  if (type === 'status') return <Badge value={v} />;
  if (type === 'bool') return <Badge value={v ? 'active' : 'inactive'} label={v ? 'Yes' : 'No'} />;
  if (v === undefined || v === null || v === '') return <span className="text-slate-400">-</span>;
  if (type === 'money') return <span className="num">{money(v)}</span>;
  if (type === 'qty') return <span className="num">{qty(v)}</span>;
  if (type === 'pct') return <span className="num">{qty(v)}%</span>;
  if (type === 'date') return <span className="whitespace-nowrap" title={`${bs(v)} BS`}>{adDate(v)}</span>;
  if (type === 'datetime') return <span className="whitespace-nowrap">{dateTime(v)}</span>;
  if (type === 'title') return <>{title(v)}</>;
  return <>{Array.isArray(v) ? v.join(', ') : String(v)}</>;
}
