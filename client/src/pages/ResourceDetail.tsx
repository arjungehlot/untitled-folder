import { ArrowRight, Check, ChevronLeft, Pencil } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ActionButtons } from '@/components/Actions';
import { Avatar } from '@/components/Brand';
import { Cell } from '@/components/Cell';
import { DataTable } from '@/components/DataTable';
import { labelFrom } from '@/components/FieldInput';
import { HUE, lookOf, Tile } from '@/components/Look';
import { PdfButton } from '@/components/PdfViewer';
import { filled, parts, show } from '@/components/RecordCard';
import { Totals } from '@/components/RecordForm';
import { Badge, Button, Card, ErrorBox, Loading } from '@/components/ui';
import { bs, cn, dateTime, get, title, useFetch } from '@/lib/utils';
import type { Resource } from '@/modules/types';
import { can } from '@/store/auth';

const STEPS: Record<string, [string, string[]][]> = {
  'purchase-orders': [['Draft', ['draft', 'rejected']], ['Approval', ['pending']], ['Approved', ['approved']], ['Receiving', ['partially_received']], ['Received', ['received', 'closed']]],
  grns: [['Draft', ['draft', 'rejected']], ['Approval', ['pending']], ['In stock', ['approved']]],
  'production-batches': [['Planned', ['planned']], ['Crushing', ['in_progress']], ['Quality check', ['qc']], ['Ready to pack', ['completed']]],
  'packaging-runs': [['Planned', ['draft']], ['Packed', ['completed']]],
  quotations: [['Draft', ['draft']], ['Sent', ['sent']], ['Accepted', ['accepted']], ['Ordered', ['converted']]],
  'sales-orders': [['Draft', ['draft', 'rejected']], ['Approval', ['pending']], ['Stock reserved', ['confirmed']], ['Dispatching', ['partially_dispatched']], ['Dispatched', ['dispatched', 'closed']]],
  dispatches: [['Draft', ['draft']], ['On the road', ['dispatched']], ['Delivered', ['delivered']]],
  'sales-invoices': [['Draft', ['draft']], ['Posted', ['posted']], ['Part paid', ['partially_paid']], ['Paid', ['paid']]],
  'purchase-invoices': [['Draft', ['draft']], ['Posted', ['posted']], ['Part paid', ['partially_paid']], ['Paid', ['paid']]],
};
function Steps({ api, r }: { api: string; r: any }) {
  const s = STEPS[api]; const st = api === 'production-batches' && r.status === 'completed' && ['pending', 'failed'].includes(r.qcStatus) ? 'qc' : r.status; const at = s?.findIndex(([, x]) => x.includes(st)) ?? -1; if (at < 0) return null; const last = at === s.length - 1;
  return <ol className="flex overflow-x-auto border-t px-3 py-2.5">{s.map(([n], i) => { const done = i < at || last; return <li key={n} aria-current={i === at ? 'step' : undefined} className="flex min-w-24 flex-1 flex-col items-center text-center"><div className="flex w-full items-center"><span className={cn('h-0.5 flex-1', i === 0 ? 'bg-transparent' : i <= at ? 'bg-leaf' : 'bg-slate-200')} /><span className={cn('flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold', done ? 'bg-leaf text-white' : i === at ? 'bg-mustard text-navy' : 'bg-slate-100 text-slate-500')}>{done ? <Check className="size-3.5" strokeWidth={3} /> : i + 1}</span><span className={cn('h-0.5 flex-1', i === s.length - 1 ? 'bg-transparent' : i < at ? 'bg-leaf' : 'bg-slate-200')} /></div><span className={cn('mt-1 px-1 text-xs', i === at ? 'font-semibold' : 'text-muted')}>{n}</span></li>; })}</ol>;
}
export function ResourceDetail({ res, id }: { res: Resource; id: string }) {
  const { data: r, error, reload } = useFetch(`/${res.api}/${id}`);
  if (error) return <ErrorBox message={error} retry={reload} />; if (!r) return <Loading />;
  const p = parts(res); const look = lookOf(res.path); const who = p.who && (p.who.render ? p.who.render(r) : get(r, p.who.key));
  // The strip under the heading holds the few facts people look for first. They are not repeated in the details below.
  const strip = [p.amount, p.who, ...p.rest.filter((c) => !c.wrap && c.type !== 'bool')].filter((c) => c !== undefined).filter((c) => filled(c, r) && r[c.key] !== 0).slice(0, 5); const top = new Set(strip.flatMap((c) => (c.key === 'party' ? ['supplier', 'customer'] : [c.key, c.key.split('.')[0]])));
  const facts: { name: string; label: string; value: ReactNode; wide?: boolean }[] = []; const taken = new Set<string>();
  for (const f of res.fields ?? []) { if (f.when && !f.when(r) || !can(f.perm) || f.name === 'status') continue; const v = get(r, f.name); taken.add(f.name); if (v === undefined || v === null || v === '') continue; facts.push({ name: f.name, label: f.label, wide: f.wide, value: f.type === 'checkbox' ? (v ? 'Yes' : 'No') : f.type === 'lookup' ? <Named v={v} text={labelFrom(r, f)} /> : f.type === 'date' ? <><Cell row={r} name={f.name} type="date" /> <span className="text-muted">({bs(v)} BS)</span></> : f.type === 'select' ? title(v) : f.type === 'url' ? <a href={v} target="_blank" rel="noreferrer noopener" className="text-primary hover:underline">{v}</a> : <Cell row={r} name={f.name} type={f.type === 'number' ? (/NPR|salary|Allowance|Cost/.test(f.label) ? 'money' : 'qty') : 'text'} /> }); }
  for (const d of res.detail ?? []) if ((!d.when || d.when(r)) && !taken.has(d.name) && get(r, d.name) !== undefined && get(r, d.name) !== null) facts.push({ name: d.name, label: d.label, value: <Cell row={r} name={d.name} type={d.type} /> });
  const st = res.status ?? 'status';
  const rest = facts.filter((f) => !top.has(f.name) && !(f.name.endsWith('.name') && top.has(f.name.split('.')[0])) && !(r.name && f.name === 'name'));
  return <div className="mx-auto max-w-[1400px]">
    <Link to={res.path} className="mb-1.5 inline-flex items-center gap-1 text-muted hover:text-ink"><ChevronLeft className="size-3.5" />{res.title}</Link>
    <section className="mb-2.5 overflow-hidden rounded-xl border bg-white">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3"><Tile {...look} className="size-11 [&_svg]:size-[22px]" /><div className="min-w-0 flex-1 basis-60"><div className="flex flex-wrap items-center gap-2"><h1 className="text-xl font-semibold leading-tight">{res.name?.(r) ?? r.no ?? res.singular}</h1>{r[st] && <Badge value={r[st]} />}{r.qcStatus && r.qcStatus !== 'not_due' && <Badge value={r.qcStatus} label={`Quality: ${title(r.qcStatus)}`} />}</div><p className="mt-0.5 text-xs text-muted">{res.singular}{r.createdByName ? `, created by ${r.createdByName} on ${dateTime(r.createdAt)}` : ''}</p></div>
        <div className="flex flex-wrap items-center gap-2 empty:hidden">{res.pdfs?.filter((x) => can(x.perm) && (!x.when || x.when(r))).map((x) => <PdfButton key={x.type} type={x.type} id={id} label={x.label} />)}
          {!res.readOnly && !res.noEdit && can(`${res.module}:edit`) && (!res.editable || res.editable(r)) && <Button variant="outline" asChild><Link to={`${res.path}/${id}/edit`}><Pencil />Edit</Link></Button>}
          {res.next?.filter((n) => can(n.perm) && n.when(r)).map((n) => <Button key={n.label} variant="outline" asChild><Link to={n.to(r)}>{n.label}<ArrowRight /></Link></Button>)}<ActionButtons res={res} record={r} reload={reload} /></div></div>
      {strip.length > 0 && <dl className="-mr-px flex flex-wrap border-t">{strip.map((c) => <div key={c.key} className={cn('min-w-0 flex-[1_1_150px] border-r px-3 py-2', c === p.amount && HUE[look.hue][1].split(' ')[1])}><dt className="truncate text-[11px] text-muted">{c.label}</dt><dd className={cn('mt-0.5 min-w-0 truncate font-semibold', c === p.amount && 'display num text-xl leading-tight')}>{c === p.who && typeof who === 'string' ? <span className="flex items-center gap-2"><Avatar name={who} className="size-6 text-[10px]" /><span className="truncate" title={who}>{who}</span></span> : <>{show(c, r)}{c.type === 'date' && <span className="block text-[11px] font-normal text-muted sm:ml-1.5 sm:inline">{bs(get(r, c.key))} BS</span>}</>}</dd></div>)}</dl>}
      <Steps api={res.api} r={r} /></section>
    <div className="flex flex-col gap-2.5 lg:flex-row lg:items-start"><div className="min-w-0 flex-1 space-y-2.5">
      {rest.length > 0 && <Card title="Details"><dl className="-mb-px -mr-px grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4">{rest.map((f) => <div key={f.label} className={cn('min-w-0 border-b border-r border-slate-100 px-3 py-2', f.wide && 'col-span-2')}><dt className="text-[11px] text-muted">{f.label}</dt><dd className="mt-0.5 whitespace-pre-line break-words font-medium leading-snug">{f.value}</dd></div>)}</dl></Card>}
      {res.extra && <res.extra record={r} reload={reload} />}
      {res.tables?.filter((t) => (!t.when || t.when(r)) && r[t.name]?.length).map((t) => <Card key={t.name} title={t.title} action={<span className="text-xs text-muted">{r[t.name].length} {r[t.name].length === 1 ? 'row' : 'rows'}</span>}><DataTable columns={t.columns} rows={r[t.name]} maxHeight="" />{res.totals && t.name === 'lines' && <div className="border-t"><Totals d={r} /></div>}</Card>)}
      {res.api === 'audit-logs' && <Changes before={r.before} after={r.after} />}</div>
      {can('audit:view') && res.api !== 'audit-logs' && <aside className="empty:hidden lg:w-72 lg:shrink-0"><History key={r.updatedAt} id={id} /></aside>}</div>
  </div>;
}
/** A linked record: its name, with the code beside it in grey. */
const Named = ({ v, text }: { v: any; text?: string }) => (v?.name ? <>{v.name}{(v.code ?? v.no) && <span className="ml-1.5 text-xs font-normal text-muted">{v.code ?? v.no}</span>}</> : <>{text ?? '-'}</>);
function Changes({ before, after }: { before?: any; after?: any }) {
  const show = (v: unknown) => (v === undefined || v === null || v === '' ? '-' : typeof v === 'object' ? JSON.stringify(v) : String(v)); const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])]; if (!keys.length) return null;
  return <Card title="Recorded values"><div className="overflow-x-auto"><table className="w-full"><thead><tr className="bg-surface text-left text-xs text-slate-600"><th className="px-4 py-2">Field</th>{before && <th className="px-4 py-2">Before</th>}{after && <th className="px-4 py-2">After</th>}</tr></thead><tbody>{keys.map((k) => <tr key={k} className="border-t align-top"><td className="px-4 py-1.5 font-medium">{k}</td>{before && <td className="max-w-md break-all px-4 py-1.5 text-muted">{show(before[k])}</td>}{after && <td className="max-w-md break-all px-4 py-1.5">{show(after[k])}</td>}</tr>)}</tbody></table></div></Card>;
}
function History({ id }: { id: string }) {
  const { data } = useFetch('/audit-logs', { entityId: id, limit: 50 }); if (!data?.rows.length) return null;
  return <Card title="History"><ol className="p-3">{data.rows.map((h: any, i: number) => <li key={h._id} className="relative flex gap-2.5 pb-3 last:pb-0">{i < data.rows.length - 1 && <span className="absolute left-3 top-6 h-full w-px bg-line" aria-hidden="true" />}<Avatar name={h.userName} className="relative size-6 rounded-full text-[10px]" /><div className="min-w-0 flex-1 leading-snug"><p><span className="font-semibold">{title(h.action)}</span> <span className="text-muted">by {h.userName}</span></p>{h.summary && <p className="text-xs">{h.summary}</p>}<Link to={`/admin/audit/${h._id}`} className="text-[11px] text-muted hover:text-primary hover:underline">{dateTime(h.createdAt)}</Link></div></li>)}</ol></Card>;
}
