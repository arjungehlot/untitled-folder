import { ArrowRight, Check, ChevronLeft, Pencil } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ActionButtons } from '@/components/Actions';
import { Cell } from '@/components/Cell';
import { DataTable } from '@/components/DataTable';
import { labelFrom } from '@/components/FieldInput';
import { PdfButton } from '@/components/PdfViewer';
import { Totals } from '@/components/RecordForm';
import { Badge, Button, Card, ErrorBox, Loading, PageHeader } from '@/components/ui';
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
  return <ol className="flex overflow-x-auto rounded-xl border bg-white p-4">{s.map(([n], i) => { const done = i < at || last; return <li key={n} aria-current={i === at ? 'step' : undefined} className="flex min-w-24 flex-1 flex-col items-center text-center"><div className="flex w-full items-center"><span className={cn('h-0.5 flex-1', i === 0 ? 'bg-transparent' : i <= at ? 'bg-leaf' : 'bg-slate-200')} /><span className={cn('flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold', done ? 'bg-leaf text-white' : i === at ? 'bg-mustard text-navy' : 'bg-slate-100 text-slate-500')}>{done ? <Check className="size-4" strokeWidth={3} /> : i + 1}</span><span className={cn('h-0.5 flex-1', i === s.length - 1 ? 'bg-transparent' : i < at ? 'bg-leaf' : 'bg-slate-200')} /></div><span className={cn('mt-1.5 px-1', i === at ? 'font-semibold' : 'text-muted')}>{n}</span></li>; })}</ol>;
}
export function ResourceDetail({ res, id }: { res: Resource; id: string }) {
  const { data: r, error, reload } = useFetch(`/${res.api}/${id}`);
  if (error) return <ErrorBox message={error} retry={reload} />; if (!r) return <Loading />;
  const facts: { label: string; value: ReactNode; wide?: boolean }[] = []; const taken = new Set<string>();
  for (const f of res.fields ?? []) { if (f.when && !f.when(r) || !can(f.perm) || f.name === 'status') continue; const v = get(r, f.name); taken.add(f.name); if (v === undefined || v === null || v === '') continue; facts.push({ label: f.label, wide: f.wide, value: f.type === 'checkbox' ? (v ? 'Yes' : 'No') : f.type === 'lookup' ? labelFrom(r, f) ?? '-' : f.type === 'date' ? <><Cell row={r} name={f.name} type="date" /> <span className="text-muted">({bs(v)} BS)</span></> : f.type === 'select' ? title(v) : f.type === 'url' ? <a href={v} target="_blank" rel="noreferrer noopener" className="text-primary hover:underline">{v}</a> : <Cell row={r} name={f.name} type={f.type === 'number' ? (/NPR|salary|Allowance|Cost/.test(f.label) ? 'money' : 'qty') : 'text'} /> }); }
  for (const d of res.detail ?? []) if ((!d.when || d.when(r)) && !taken.has(d.name) && get(r, d.name) !== undefined && get(r, d.name) !== null) facts.push({ label: d.label, value: <Cell row={r} name={d.name} type={d.type} /> });
  const st = res.status ?? 'status';
  return <div className="mx-auto max-w-6xl">
    <Link to={res.path} className="mb-2 inline-flex items-center gap-1 text-muted hover:text-ink"><ChevronLeft className="size-3.5" />{res.title}</Link>
    <PageHeader title={res.name?.(r) ?? r.no ?? res.singular} badge={<>{r[st] && <Badge value={r[st]} />}{r.qcStatus && r.qcStatus !== 'not_due' && <Badge value={r.qcStatus} label={`Quality: ${title(r.qcStatus)}`} />}</>} sub={r.createdByName ? `Created by ${r.createdByName}, ${dateTime(r.createdAt)}` : undefined}>
      {res.pdfs?.filter((p) => can(p.perm) && (!p.when || p.when(r))).map((p) => <PdfButton key={p.type} type={p.type} id={id} label={p.label} />)}
      {!res.readOnly && !res.noEdit && can(`${res.module}:edit`) && (!res.editable || res.editable(r)) && <Button variant="outline" asChild><Link to={`${res.path}/${id}/edit`}><Pencil />Edit</Link></Button>}
      {res.next?.filter((n) => can(n.perm) && n.when(r)).map((n) => <Button key={n.label} variant="outline" asChild><Link to={n.to(r)}>{n.label}<ArrowRight /></Link></Button>)}<ActionButtons res={res} record={r} reload={reload} /></PageHeader>
    <div className="space-y-4"><Steps api={res.api} r={r} /><Card title="Details"><dl className="grid gap-x-6 gap-y-3 p-4 sm:grid-cols-2 lg:grid-cols-4">{facts.map((f) => <div key={f.label} className={f.wide ? 'sm:col-span-2' : ''}><dt className="text-xs text-muted">{f.label}</dt><dd className="mt-0.5 whitespace-pre-line break-words font-medium">{f.value}</dd></div>)}</dl></Card>
      {res.extra && <res.extra record={r} reload={reload} />}
      {res.tables?.filter((t) => (!t.when || t.when(r)) && r[t.name]?.length).map((t) => <Card key={t.name} title={t.title}><DataTable columns={t.columns} rows={r[t.name]} maxHeight="" />{res.totals && t.name === 'lines' && <div className="border-t"><Totals d={r} /></div>}</Card>)}
      {res.api === 'audit-logs' && <Changes before={r.before} after={r.after} />}{can('audit:view') && res.api !== 'audit-logs' && <History key={r.updatedAt} id={id} />}</div>
  </div>;
}
function Changes({ before, after }: { before?: any; after?: any }) {
  const show = (v: unknown) => (v === undefined || v === null || v === '' ? '-' : typeof v === 'object' ? JSON.stringify(v) : String(v)); const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])]; if (!keys.length) return null;
  return <Card title="Recorded values"><div className="overflow-x-auto"><table className="w-full"><thead><tr className="bg-surface text-left text-xs text-slate-600"><th className="px-4 py-2">Field</th>{before && <th className="px-4 py-2">Before</th>}{after && <th className="px-4 py-2">After</th>}</tr></thead><tbody>{keys.map((k) => <tr key={k} className="border-t align-top"><td className="px-4 py-1.5 font-medium">{k}</td>{before && <td className="max-w-md break-all px-4 py-1.5 text-muted">{show(before[k])}</td>}{after && <td className="max-w-md break-all px-4 py-1.5">{show(after[k])}</td>}</tr>)}</tbody></table></div></Card>;
}
function History({ id }: { id: string }) {
  const { data } = useFetch('/audit-logs', { entityId: id, limit: 50 }); if (!data?.rows.length) return null;
  return <Card title="History"><ol className="divide-y">{data.rows.map((h: any) => <li key={h._id} className="flex flex-wrap items-center gap-x-2 px-4 py-2"><span className="font-medium">{title(h.action)}</span><span className="text-muted">by {h.userName}</span>{h.summary && <span>{h.summary}</span>}<Link to={`/admin/audit/${h._id}`} className="ml-auto text-xs text-muted hover:text-primary hover:underline">{dateTime(h.createdAt)}</Link></li>)}</ol></Card>;
}
