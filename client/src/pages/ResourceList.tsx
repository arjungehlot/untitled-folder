import { Download, Eye, FileSpreadsheet, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { Avatar } from '@/components/Brand';
import { DataTable } from '@/components/DataTable';
import { LookupSelect } from '@/components/LookupSelect';
import { Badge, Button, Empty, Input, Menu, MenuItem, Modal, PageHeader, Select } from '@/components/ui';
import { api, download, errorText } from '@/lib/api';
import { cn, get, qty, title, useFetch } from '@/lib/utils';
import type { Resource } from '@/modules/types';
import { can } from '@/store/auth';

const PARTY = new Set(['supplier.name', 'customer.name', 'employee.name']); const FACES = new Set(['suppliers', 'customers', 'employees', 'leads']); const ID = new Set(['no', 'batchNo']);
function MachineCards({ rows }: { rows: any[] }) {
  return <ul className="mb-4 grid gap-4 md:grid-cols-3">{rows.map((m) => { const eff = m.runningHours ? (m.seedInputKg / (m.runningHours * m.capacityKgPerHour)) * 100 : 0; const total = m.seedInputKg || 1; return <li key={m._id} className="rounded-xl border bg-white p-4"><div className="flex items-start justify-between"><div><p className="display text-xl font-semibold">{m.code}</p><p className="text-muted">{m.name}, {m.capacityKgPerHour} kg/h</p></div><Badge value={m.status} /></div><p className="display mt-4 text-3xl font-semibold">{eff.toFixed(0)}%<span className="ml-1.5 font-sans text-xs font-normal text-muted">efficiency</span></p><div className="mt-3 flex h-3 gap-0.5 overflow-hidden rounded-full"><span className="bg-mustard" style={{ width: `${(m.oilOutputKg / total) * 100}%` }} /><span className="bg-cake" style={{ width: `${(m.cakeOutputKg / total) * 100}%` }} /><span className="flex-1 bg-slate-200" /></div><p className="mt-2 text-xs text-muted">{qty(Math.round(m.oilOutputKg))} kg oil and {qty(Math.round(m.cakeOutputKg))} kg cake from {qty(m.seedInputKg)} kg seed</p></li>; })}</ul>;
}
export function ResourceList({ res }: { res: Resource }) {
  const [sp, setSp] = useSearchParams(); const nav = useNavigate(); const [q, setQ] = useState(sp.get('q') ?? ''); const [del, setDel] = useState<any>(null); const [busy, setBusy] = useState(false);
  const columns = res.columns.map((c) => (PARTY.has(c.key) || (c.key === 'name' && FACES.has(res.api))) && !c.render ? { ...c, render: (r: any) => <span className="flex items-center gap-2.5"><Avatar name={get(r, c.key)} /><span className="truncate font-medium">{get(r, c.key) ?? '-'}</span></span> } : ID.has(c.key) && !res.noDetail ? { ...c, render: (r: any) => <span className="font-semibold text-primary">{r[c.key]}</span> } : c);
  const params: Record<string, string> = Object.fromEntries(sp); const { data, loading, error, reload } = useFetch(`/${res.api}`, { sort: res.defaultSort, ...params });
  const set = (k: Record<string, string>) => setSp((p) => { const n = new URLSearchParams(p); if (!('page' in k)) n.delete('page'); for (const [a, b] of Object.entries(k)) if (b) n.set(a, b); else n.delete(a); return n; }, { replace: true });
  useEffect(() => { const t = setTimeout(() => { if (q !== (sp.get('q') ?? '')) set({ q }); }, 300); return () => clearTimeout(t); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  const tabs = res.filters?.find((f) => f.options && ['status', 'result', 'category', 'type'].includes(f.name));
  const edit = !res.readOnly && !res.noEdit && can(`${res.module}:edit`); const rem = !res.readOnly && can(`${res.module}:delete`); const filtered = Object.keys(params).some((k) => k !== 'page' && k !== 'sort');
  const exp = (format: string) => { toast.promise(download(`/${res.api}/export`, { ...params, format }, `${res.api}.${format}`), { loading: 'Preparing file', success: 'File downloaded', error: (e: Error) => e.message }); };
  const remove = async () => { setBusy(true); try { await api.delete(`/${res.api}/${del._id}`); toast.success(`${res.singular} deleted`); setDel(null); void reload(); } catch (e) { toast.error(errorText(e)); setDel(null); } finally { setBusy(false); } };
  return <>
    <PageHeader title={res.title} sub={res.hint}>{res.toolbar && <res.toolbar reload={reload} />}{can(`${res.module}:export`) && res.api !== 'payroll-runs' && <Menu trigger={<Button variant="outline"><Download />Export</Button>}><MenuItem onSelect={() => exp('xlsx')}><FileSpreadsheet />Excel (.xlsx)</MenuItem><MenuItem onSelect={() => exp('csv')}><Download />CSV</MenuItem></Menu>}{!res.readOnly && can(`${res.module}:create`) && <Button asChild><Link to={`${res.path}/new`}><Plus />New {res.singular.toLowerCase()}</Link></Button>}</PageHeader>
    {res.api === 'machines' && <MachineCards rows={data?.rows ?? []} />}
    {tabs && <div role="group" aria-label="Filter by status" className="mb-3 flex gap-1.5 overflow-x-auto pb-1">{['', ...tabs.options!].map((o) => <button key={o} type="button" aria-pressed={(params[tabs.name] ?? '') === o} onClick={() => set({ [tabs.name]: o })} className={cn('whitespace-nowrap rounded-full border px-3 py-1.5 font-medium', (params[tabs.name] ?? '') === o ? 'border-navy bg-navy text-white' : 'bg-white text-slate-600 hover:border-slate-400')}>{o ? title(o) : 'All'}</button>)}</div>}
    <div className="overflow-hidden rounded-xl border bg-white">
      <div className="flex flex-wrap items-center gap-2 border-b p-2.5">{res.api !== 'stock-levels' && <div className="relative w-full sm:w-60"><Search className="absolute left-2.5 top-2.5 size-3.5 text-muted" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${res.title.toLowerCase()}`} aria-label={`Search ${res.title.toLowerCase()}`} className="pl-8" /></div>}
        {res.filters?.filter((f) => f !== tabs).map((f) => f.lookup ? <div key={f.name} className="w-48"><LookupSelect type={f.lookup} value={params[f.name]} placeholder={`All ${f.label.toLowerCase()}s`} ariaLabel={f.label} clearable onChange={(v) => set({ [f.name]: v })} /></div> : <Select key={f.name} className="w-40" aria-label={f.label} value={params[f.name] ?? ''} onChange={(e) => set({ [f.name]: e.target.value })}><option value="">{f.label}: all</option>{f.options!.map((o) => <option key={o} value={o}>{title(o)}</option>)}</Select>)}
        {res.dates && <div className="flex items-center gap-1.5"><Input type="date" aria-label="From date" className="w-36" value={params.from ?? ''} onChange={(e) => set({ from: e.target.value })} /><span className="text-muted">to</span><Input type="date" aria-label="To date" className="w-36" value={params.to ?? ''} onChange={(e) => set({ to: e.target.value })} /></div>}
        {filtered && <Button variant="ghost" onClick={() => { setQ(''); setSp({}, { replace: true }); }}><X />Clear</Button>}</div>
      <DataTable columns={columns} rows={data?.rows ?? []} total={data?.total} page={data?.page} limit={data?.limit} sort={params.sort ?? res.defaultSort ?? ''} onSort={(sort) => set({ sort })} onPage={(p) => set({ page: String(p) })} loading={loading} error={error} retry={reload} onRow={res.noDetail ? undefined : (r) => nav(`${res.path}/${r._id}`)}
        empty={<Empty title={filtered ? 'Nothing matches these filters' : `No ${res.title.toLowerCase()} yet`}>{!filtered && !res.readOnly && can(`${res.module}:create`) && <Link className="font-medium text-primary hover:underline" to={`${res.path}/new`}>Add the first one</Link>}</Empty>}
        actions={res.noDetail && !edit && !rem ? undefined : (r) => <>{!res.noDetail && <Button variant="ghost" size="iconSm" aria-label="View details" title="View details" onClick={() => nav(`${res.path}/${r._id}`)}><Eye /></Button>}{edit && (!res.editable || res.editable(r)) && <Button variant="ghost" size="iconSm" aria-label="Edit" title="Edit" onClick={() => nav(`${res.path}/${r._id}/edit`)}><Pencil /></Button>}{rem && (!res.removable || res.removable(r)) && <Button variant="ghost" size="iconSm" aria-label="Delete" title="Delete" onClick={() => setDel(r)}><Trash2 /></Button>}</>} />
    </div>
    <Modal open={!!del} onClose={() => setDel(null)} title={`Delete ${res.singular.toLowerCase()}?`} description="This cannot be undone. The deletion is recorded in the audit log." footer={<><Button variant="outline" onClick={() => setDel(null)}>Keep it</Button><Button variant="danger" loading={busy} onClick={() => void remove()}>Delete</Button></>}><p className="font-medium">{del && (res.name?.(del) ?? del.no ?? del.name)}</p></Modal>
  </>;
}
