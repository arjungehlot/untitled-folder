import { ArrowRight, Check, ChevronLeft, Pencil } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ActionButtons } from '@/components/Actions';
import { Cell } from '@/components/Cell';
import { DataTable, type Col } from '@/components/DataTable';
import { labelFrom } from '@/components/FieldInput';
import { lookOf, Tile } from '@/components/Look';
import { PartyPanel } from '@/components/PartyPanel';
import { PdfButton } from '@/components/PdfViewer';
import { filled, parts, show } from '@/components/RecordCard';
import { Badge, Bone, Button, Card, ErrorBox } from '@/components/ui';
import { bs, cn, dateTime, get, money, qty, title, todayIso, useFetch } from '@/lib/utils';
import type { Resource, Table } from '@/modules/types';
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
  return <ol className="flex overflow-x-auto border-t px-4 py-2.5">{s.map(([n], i) => { const done = i < at || last; const now = i === at && !last; return <li key={n} aria-current={i === at ? 'step' : undefined} className={cn('flex shrink-0 items-center gap-2', i < s.length - 1 && 'min-w-32 flex-1')}>
    <span className={cn('flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold', done ? 'bg-primary/10 text-primary' : now ? 'bg-primary text-white' : 'border border-slate-300 text-slate-500')}>{done ? <Check className="size-3" strokeWidth={3} /> : i + 1}</span>
    <span className={cn('whitespace-nowrap text-xs', i === at ? 'font-semibold' : done ? 'text-ink' : 'text-muted')}>{n}</span>{i < s.length - 1 && <span className={cn('mr-2 h-px min-w-4 flex-1', i < at ? 'bg-primary/40' : 'bg-slate-200')} />}</li>; })}</ol>;
}
const DONE = new Set(['receivedQty', 'reservedQty', 'dispatchedQty', 'invoicedQty']);
/** Items of an order or invoice with the total underneath. */
function Items({ t, r }: { t: Table; r: any }) {
  const rows: any[] = r[t.name]; const cols: Col[] = t.columns.filter((c) => c.key !== 'item.uom' && !(c.key === 'discountPct' && !rows.some((l) => l.discountPct))).map((c) => (c.key === 'item.name' ? { ...c, wrap: false, render: (l: any) => <span className="block min-w-44 whitespace-normal font-medium">{l.item?.name}</span> }
    : c.key === 'qty' ? { ...c, render: (l: any) => <span className="whitespace-nowrap">{qty(l.qty)} <span className="text-xs text-muted">{l.item?.uom}</span></span> }
    : c.key === 'amount' ? { ...c, render: (l: any) => <span className="font-semibold">{money(l.amount)}</span> }
    : DONE.has(c.key) ? { ...c, render: (l: any) => (l[c.key] ? qty(l[c.key]) : <span className="text-slate-400">-</span>) } : c));
  return <Card title={t.title} action={<span className="text-xs text-muted">{rows.length} {rows.length === 1 ? 'item' : 'items'}</span>}><DataTable columns={cols} rows={rows} maxHeight="" />
    <dl className="flex flex-wrap items-end justify-end gap-x-7 gap-y-1.5 px-3 py-2.5">{([['Gross', r.subTotal], ['Discount', r.discountTotal], ['Non-taxable', r.nonTaxableAmount], ['Taxable', r.taxableAmount], [`VAT ${r.vatRate}%`, r.vatAmount]] as const).filter(([k, v]) => v || k === 'Gross').map(([k, v]) => <div key={k} className="text-right"><dt className="text-[11px] text-muted">{k}</dt><dd className="num">{money(v)}</dd></div>)}<div className="border-l pl-7 text-right"><dt className="text-[11px] text-muted">Total (NPR)</dt><dd className="display num text-xl font-semibold leading-tight">{money(r.total)}</dd></div></dl></Card>;
}
const OPEN = new Set(['draft', 'pending', 'approved', 'confirmed', 'sent', 'accepted', 'posted', 'partially_paid', 'partially_received', 'partially_dispatched', 'planned', 'in_progress']); const AIM = new Set(['deliveryDate', 'dueDate', 'expectedDate', 'validUntil']);
/** How far away a promised date is, while the record is still open. Only a missed date is shown in red. */
function Left({ d }: { d: string }) { const n = Math.round((Date.parse(d.slice(0, 10)) - Date.parse(todayIso())) / 864e5); return <span className={cn('ml-1.5 whitespace-nowrap text-xs', n < 0 ? 'font-semibold text-red-700' : 'font-normal text-muted')}>{n === 0 ? 'today' : n < 0 ? `${-n} ${n === -1 ? 'day' : 'days'} late` : `in ${n} ${n === 1 ? 'day' : 'days'}`}</span>; }
/** The outline of the page while the record loads, so nothing jumps when it arrives. */
const Outline = ({ side }: { side: boolean }) => <div className="late mx-auto max-w-[1400px]" role="status" aria-label="Loading"><Bone className="mb-2.5 h-3.5 w-28" /><div className="mb-2.5 rounded-xl border bg-white"><div className="flex items-center gap-3 px-4 py-3"><Bone className="size-10 rounded-lg" /><div className="space-y-2"><Bone className="h-4 w-40" /><Bone className="h-3 w-64" /></div></div><div className="grid grid-cols-2 gap-6 border-t px-4 py-3 sm:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="space-y-2"><Bone className="h-2.5 w-16" /><Bone className="h-4 w-28" /></div>)}</div><div className="border-t px-4 py-3.5"><Bone className="h-3 w-full" /></div></div>
  <div className="flex flex-col gap-2.5 lg:flex-row"><div className="h-52 flex-1 space-y-3 rounded-xl border bg-white p-4"><Bone className="h-4 w-20" />{[0, 1, 2].map((i) => <Bone key={i} className="h-3.5 w-full" />)}</div>{side && <div className="h-80 rounded-xl border bg-white lg:w-[17rem] lg:shrink-0 2xl:w-72" />}</div></div>;

export function ResourceDetail({ res, id }: { res: Resource; id: string }) {
  const { data: r, error, reload } = useFetch(`/${res.api}/${id}`);
  if (error) return <ErrorBox message={error} retry={reload} />; if (!r) return <Outline side={!!res.columns.some((c) => /^(customer|supplier)\.name$|^party$/.test(c.key))} />;
  const p = parts(res); const look = lookOf(res.path); const who = p.who && (p.who.render ? p.who.render(r) : get(r, p.who.key));
  // The strip under the heading holds the few facts people look for first. They are not repeated in the details below.
  const strip = [p.amount, p.who, ...p.rest.filter((c) => !c.wrap && c.type !== 'bool')].filter((c) => c !== undefined).filter((c) => filled(c, r) && r[c.key] !== 0).slice(0, 5); const top = new Set(strip.flatMap((c) => (c.key === 'party' ? ['supplier', 'customer'] : [c.key, c.key.split('.')[0]])));
  const facts: { name: string; label: string; value: ReactNode; wide?: boolean }[] = []; const taken = new Set<string>();
  for (const f of res.fields ?? []) { if (f.when && !f.when(r) || !can(f.perm) || f.name === 'status') continue; const v = get(r, f.name); taken.add(f.name); if (v === undefined || v === null || v === '') continue; facts.push({ name: f.name, label: f.label, wide: f.wide, value: f.type === 'checkbox' ? (v ? 'Yes' : 'No') : f.type === 'lookup' ? <Named v={v} text={labelFrom(r, f)} /> : f.type === 'date' ? <><Cell row={r} name={f.name} type="date" /> <span className="text-muted">({bs(v)} BS)</span></> : f.type === 'select' ? title(v) : f.type === 'url' ? <a href={v} target="_blank" rel="noreferrer noopener" className="text-primary hover:underline">{v}</a> : <Cell row={r} name={f.name} type={f.type === 'number' ? (/NPR|salary|Allowance|Cost/.test(f.label) ? 'money' : 'qty') : 'text'} /> }); }
  for (const d of res.detail ?? []) if ((!d.when || d.when(r)) && !taken.has(d.name) && get(r, d.name) !== undefined && get(r, d.name) !== null) facts.push({ name: d.name, label: d.label, value: <Cell row={r} name={d.name} type={d.type} /> });
  const st = res.status ?? 'status';
  const rest = facts.filter((f) => !top.has(f.name) && !(f.name.endsWith('.name') && top.has(f.name.split('.')[0])) && !(r.name && f.name === 'name'));
  const short = rest.length <= 5 && !rest.some((f) => typeof f.value === 'string' && f.value.length > 160); const kind = r.customer?._id ? 'customer' : r.supplier?._id ? 'supplier' : undefined; const party = kind && can(`${kind}s:view`) ? { kind: kind as 'customer' | 'supplier', id: r[kind]._id as string } : undefined;
  // An order that has not been invoiced yet will still add to what the customer owes.
  const coming = res.api === 'sales-orders' && !['cancelled', 'rejected', 'closed'].includes(r.status) && !r.lines?.some((l: any) => l.invoicedQty > 0) ? r.total : 0;
  return <div className="appear mx-auto max-w-[1400px]">
    <Link to={res.path} className="mb-1.5 inline-flex items-center gap-1 text-muted hover:text-ink"><ChevronLeft className="size-3.5" />{res.title}</Link>
    <section className="mb-2.5 overflow-hidden rounded-xl border bg-white">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5"><Tile {...look} className="size-10 bg-navy text-white [&_svg]:size-5" /><div className="min-w-0 flex-1 basis-60"><div className="flex flex-wrap items-center gap-2"><h1 className="text-xl font-semibold leading-tight">{res.name?.(r) ?? r.no ?? res.singular}</h1>{r[st] && <Badge value={r[st]} />}{r.qcStatus && r.qcStatus !== 'not_due' && <Badge value={r.qcStatus} label={`Quality: ${title(r.qcStatus)}`} />}</div><p className="mt-0.5 text-xs text-muted">{res.singular}{r.createdByName ? `, created by ${r.createdByName} on ${dateTime(r.createdAt)}` : ''}</p></div>
        <div className="flex flex-wrap items-center gap-2 empty:hidden">{res.pdfs?.filter((x) => can(x.perm) && (!x.when || x.when(r))).map((x) => <PdfButton key={x.type} type={x.type} id={id} label={x.label} />)}
          {!res.readOnly && !res.noEdit && can(`${res.module}:edit`) && (!res.editable || res.editable(r)) && <Button variant="outline" asChild><Link to={`${res.path}/${id}/edit`}><Pencil />Edit</Link></Button>}
          {res.next?.filter((n) => can(n.perm) && n.when(r)).map((n) => <Button key={n.label} variant="outline" asChild><Link to={n.to(r)}>{n.label}<ArrowRight /></Link></Button>)}<ActionButtons res={res} record={r} reload={reload} /></div></div>
      {strip.length > 0 && <dl className="-mr-px flex flex-wrap border-t">{strip.map((c) => { const raw = get(r, c.key); const aim = c.type === 'date' && AIM.has(c.key) && OPEN.has(r.status); return <div key={c.key} className="min-w-0 max-w-full flex-[1_1_150px] border-r px-4 py-2 sm:flex-auto"><dt className="truncate text-[11px] leading-tight text-muted">{c.label}</dt><dd className={cn('mt-0.5 min-w-0 truncate font-semibold leading-6', c === p.amount && 'display num text-xl')} title={c === p.who && typeof who === 'string' ? who : undefined}>{c === p.amount && typeof raw === 'number' ? money(raw) : show(c, r)}{c.type === 'date' && (aim ? <Left d={raw} /> : <span className="block text-[11px] font-normal text-muted sm:ml-1.5 sm:inline">{bs(raw)} BS</span>)}</dd></div>; })}</dl>}
      <Steps api={res.api} r={r} />
      {short && rest.length > 0 && <dl className="flex flex-wrap gap-x-7 gap-y-1 border-t px-4 py-2">{rest.map((f) => <div key={f.label} className="flex min-w-0 flex-wrap items-baseline gap-x-1.5"><dt className="text-xs text-muted">{f.label}</dt><dd className="min-w-0 whitespace-pre-line break-words font-medium">{f.value}</dd></div>)}</dl>}</section>
    <div className="flex flex-col gap-2.5 lg:flex-row lg:items-start"><div className="min-w-0 flex-1 space-y-2.5">
      {!short && rest.length > 0 && <Card title="Details"><dl className="-mb-px -mr-px grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4">{rest.map((f) => <div key={f.label} className={cn('min-w-0 border-b border-r border-slate-100 px-3 py-2', f.wide && 'col-span-2')}><dt className="text-[11px] text-muted">{f.label}</dt><dd className="mt-0.5 whitespace-pre-line break-words font-medium leading-snug">{f.value}</dd></div>)}</dl></Card>}
      {res.extra && <res.extra record={r} reload={reload} />}
      {res.tables?.filter((t) => (!t.when || t.when(r)) && r[t.name]?.length).map((t) => <div key={t.name}>{res.totals && t.name === 'lines' ? <Items t={t} r={r} /> : <Card title={t.title} action={<span className="text-xs text-muted">{r[t.name].length} {r[t.name].length === 1 ? 'row' : 'rows'}</span>}><DataTable columns={t.columns} rows={r[t.name]} maxHeight="" /></Card>}</div>)}
      {res.api === 'audit-logs' && <Changes before={r.before} after={r.after} />}
      {res.api !== 'audit-logs' && can('audit:view') && <History id={id} stamp={r.updatedAt} />}</div>
      {party && <aside className="lg:w-[17rem] lg:shrink-0 2xl:w-72"><PartyPanel party={party} total={coming} stamp={r.updatedAt} link /></aside>}</div>
  </div>;
}
/** A linked record: its name, with the code beside it in grey. */
const Named = ({ v, text }: { v: any; text?: string }) => (v?.name ? <>{v.name}{(v.code ?? v.no) && <span className="ml-1.5 text-xs font-normal text-muted">{v.code ?? v.no}</span>}</> : <>{text ?? '-'}</>);
function Changes({ before, after }: { before?: any; after?: any }) {
  const show = (v: unknown) => (v === undefined || v === null || v === '' ? '-' : typeof v === 'object' ? JSON.stringify(v) : String(v)); const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])]; if (!keys.length) return null;
  return <Card title="Recorded values"><div className="overflow-x-auto"><table className="w-full"><thead><tr className="bg-surface text-left text-xs text-slate-600"><th className="px-4 py-2">Field</th>{before && <th className="px-4 py-2">Before</th>}{after && <th className="px-4 py-2">After</th>}</tr></thead><tbody>{keys.map((k) => <tr key={k} className="border-t align-top"><td className="px-4 py-1.5 font-medium">{k}</td>{before && <td className="max-w-md break-all px-4 py-1.5 text-muted">{show(before[k])}</td>}{after && <td className="max-w-md break-all px-4 py-1.5">{show(after[k])}</td>}</tr>)}</tbody></table></div></Card>;
}
function History({ id, stamp }: { id: string; stamp?: string }) {
  const { data, reload } = useFetch('/audit-logs', { entityId: id, limit: 50 }); const seen = useRef(stamp); useEffect(() => { if (seen.current !== stamp) { seen.current = stamp; void reload(); } }, [stamp, reload]); if (!data?.rows.length) return null;
  return <Card title="History" className="appear"><ol className="divide-y divide-slate-100">{data.rows.map((h: any) => <li key={h._id} className="flex flex-wrap items-baseline gap-x-3 px-3 py-1.5"><span className="w-24 shrink-0 font-medium">{title(h.action)}</span><span className="min-w-0 flex-1 basis-40">{h.userName}{h.summary && <span className="text-muted">, {h.summary}</span>}</span><Link to={`/admin/audit/${h._id}`} className="num text-xs text-muted hover:text-primary hover:underline">{dateTime(h.createdAt)}</Link></li>)}</ol></Card>;
}
