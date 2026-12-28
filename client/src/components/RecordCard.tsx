import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Avatar } from '@/components/Brand';
import { Cell } from '@/components/Cell';
import type { Col } from '@/components/DataTable';
import { HUE, lookOf, Tile } from '@/components/Look';
import { cn, get } from '@/lib/utils';
import type { Resource } from '@/modules/types';

const WHO = ['supplier.name', 'customer.name', 'employee.name', 'party']; const NAMES = ['name', 'title', 'no', 'batchNo', 'month'];
export const show = (c: Col, r: any): ReactNode => (c.render ? c.render(r) : <Cell row={r} name={c.key} type={c.type} />);
export const filled = (c: Col, r: any) => { const v = c.render ? c.render(r) : get(r, c.key); return v !== undefined && v !== null && v !== '' && v !== '-'; };
/** Sorts the columns of a module into the parts of a card: heading, who, main amount, status and the rest. */
export function parts(res: Resource) {
  const cols = res.columns; const has = (k: string) => cols.find((c) => c.key === k); const status = cols.find((c) => c.type === 'status');
  const head = (res.noDetail ? ['item.name', 'employee.name'] : NAMES).map(has).find(Boolean) ?? cols[0]; const who = WHO.map(has).find((c) => c && c !== head);
  const cash = cols.filter((c) => c.type === 'money'); const amount = cash.findLast((c) => c.label.includes('(NPR)')) ?? cash.at(-1); const code = cols.find((c) => (c.key === 'code' || c.key === 'no' || c.key === 'item.code' || c.key === 'employee.code') && c !== head);
  return { head, who, amount, status, code, rest: cols.filter((c) => ![head, who, amount, status, code].includes(c)) };
}
export function RecordCard({ res, r, actions }: { res: Resource; r: any; actions?: ReactNode }) {
  const p = parts(res); const look = lookOf(res.path); const name = p.who && (p.who.render ? p.who.render(r) : get(r, p.who.key)); const heading = <>{show(p.head, r)}</>;
  return <article className={cn('relative flex h-full flex-col rounded-xl border border-slate-200 bg-white transition-[border-color,box-shadow]', !res.noDetail && 'hover:border-primary/50 hover:shadow-md')}>
    <div className="flex items-start gap-2.5 p-3 pb-2"><Tile {...look} /><div className="min-w-0 flex-1"><p className="truncate font-semibold leading-tight">{res.noDetail ? heading : <Link to={`${res.path}/${r._id}`} className="text-ink after:absolute after:inset-0 after:rounded-xl hover:text-primary">{heading}</Link>}</p><p className="mt-0.5 truncate text-xs text-muted">{p.code ? show(p.code, r) : typeof name === 'string' ? name : p.rest[0] && filled(p.rest[0], r) ? show(p.rest[0], r) : null}</p></div>{p.status && show(p.status, r)}</div>
    {p.code && typeof name === 'string' && <p className="flex items-center gap-2 px-3 pb-2"><Avatar name={name} className="size-6 text-[10px]" /><span className="truncate font-medium">{name}</span></p>}
    <dl className="grid flex-1 grid-cols-2 content-start gap-x-3 gap-y-1.5 px-3 pb-2.5">{p.rest.filter((c, i) => filled(c, r) && !(c.key === 'isActive' && r.isActive) && !(i === 0 && !p.code && typeof name !== 'string')).slice(0, 6).map((c) => <div key={c.key} className="min-w-0"><dt className="truncate text-[11px] text-muted">{c.label}</dt><dd className="truncate text-[12.5px] font-medium">{show(c, r)}</dd></div>)}</dl>
    {(p.amount || actions) && <div className={cn('flex min-h-10 items-center justify-between gap-2 rounded-b-xl border-t px-3 py-1', p.amount && HUE[look.hue][1].split(' ')[1])}>{p.amount ? <p className="min-w-0 truncate"><span className="display num text-base font-semibold">{show(p.amount, r)}</span><span className="ml-1.5 text-[11px] text-muted">{p.amount.label}</span></p> : <span />}{actions && <div className="relative z-10 flex shrink-0">{actions}</div>}</div>}
  </article>;
}
