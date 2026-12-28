import { Check, ChevronsUpDown, Loader2, Search, X } from 'lucide-react';
import { Fragment, useEffect, useRef, useState } from 'react';
import { Popover } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { cn, title } from '@/lib/utils';

export interface Option { value: string; label: string; [k: string]: any }
const cache = new Map<string, { at: number; p: Promise<Option[]> }>();
/** Short cache so a form with many rows asks the server once. */
export function loadOptions(type: string, params: Record<string, string> = {}) {
  const k = JSON.stringify([type, params]); const c = cache.get(k); if (c && Date.now() - c.at < 15000) return c.p;
  const p = api.get<Option[]>(`/lookups/${type}`, { params }).then((r) => r.data).catch((e) => { cache.delete(k); throw e; }); cache.set(k, { at: Date.now(), p }); return p;
}
export const clearOptions = () => cache.clear();

/** Labels arrive as "FG-500 · Mustard Oil 500 ML". The code and the name are shown in their own columns. A document such as "PO-8384-0019 · Chitwan Agro" is known by its number, so there the number comes first. */
const split = (label = ''): [string | undefined, string] => { const i = label.indexOf(' · '); if (i < 0) return [undefined, label]; const a = label.slice(0, i); const b = label.slice(i + 3).replaceAll(' · ', ', '); return /^[A-Z]+-\d{4}-\d+/.test(a) ? [b, a] : [a, b]; };
/** What people sell and pick most comes first. */
const GROUPS = ['finished', 'cake', 'bulk_oil', 'raw_material', 'packaging'];
const grouped = (o: Option[]) => (new Set(o.map((x) => x.category)).size > 1 ? [...o].sort((a, b) => GROUPS.indexOf(a.category) - GROUPS.indexOf(b.category)) : o);
interface Props { type: string; params?: Record<string, string>; value?: string; label?: string; onChange: (v: string, o?: Option) => void; disabled?: boolean; invalid?: boolean; id?: string; placeholder?: string; ariaLabel?: string; clearable?: boolean }
export function LookupSelect({ type, params, value, label, onChange, disabled, invalid, id, placeholder = 'Choose', ariaLabel, clearable }: Props) {
  const [open, setOpen] = useState(false); const [q, setQ] = useState(''); const [opts, setOpts] = useState<Option[]>([]); const [loading, setLoading] = useState(false); const [err, setErr] = useState(''); const [hi, setHi] = useState(0); const key = JSON.stringify(params ?? {}); const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open && !value) return; let live = true;
    const t = setTimeout(() => { setLoading(true); setErr(''); loadOptions(type, { ...JSON.parse(key), ...(q ? { q } : {}) }).then((o) => { if (live) { const g = grouped(o); setOpts(g); setHi(Math.max(0, g.findIndex((x) => x.value === value))); } }).catch((e) => live && setErr(errorText(e))).finally(() => live && setLoading(false)); }, q ? 200 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [open, type, key, q, value]);
  const cur = opts.find((o) => o.value === value); const [kept, setKept] = useState(label); useEffect(() => { if (cur) setKept(cur.label); }, [cur]); useEffect(() => { if (label) setKept(label); }, [label]);
  const pick = (o: Option) => { setKept(o.label); onChange(o.value, o); setOpen(false); setQ(''); };
  const [code, name] = split(kept ?? 'Selected'); const stock = opts.some((o) => o.available !== undefined); const cats = new Set(opts.map((o) => o.category)).size > 1; const coded = opts.some((o) => split(o.label)[0]); const docs = /^[A-Z]+-\d{4}-\d+/.test(opts[0]?.label ?? '');
  useEffect(() => { if (open) list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }); }, [open, opts]);
  return <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) setQ(''); }} className={cn('flex max-h-[min(22rem,var(--radix-popover-content-available-height))] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-xl shadow-xl', stock ? 'w-[max(var(--radix-popover-trigger-width),30rem)]' : 'w-[max(var(--radix-popover-trigger-width),21rem)]')} trigger={
    <button type="button" id={id} role="combobox" aria-expanded={open} aria-label={ariaLabel} aria-invalid={invalid} disabled={disabled} className="control flex items-center justify-between gap-2 text-left">{value ? <span className="flex h-5 min-w-0 flex-1 flex-wrap items-baseline gap-x-1.5 overflow-hidden leading-5" title={kept}><span className="max-w-full truncate">{name}</span>{code && <span className="text-xs leading-5 text-muted">{code}</span>}</span> : <span className="truncate text-slate-400">{placeholder}</span>}
      {clearable && value && !disabled ? <span role="button" tabIndex={-1} aria-label="Clear" onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); onChange(''); }}><X className="size-3.5 text-muted" /></span> : <ChevronsUpDown className="size-3.5 shrink-0 text-muted" />}</button>}>
    <div className="relative shrink-0 border-b"><Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted" aria-hidden="true" /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or code" aria-label="Search options" className="h-10 w-full bg-transparent pl-9 pr-3 outline-none" onKeyDown={(e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = Math.max(0, Math.min(opts.length - 1, hi + (e.key === 'ArrowDown' ? 1 : -1))); setHi(n); list.current?.querySelector(`[data-i="${n}"]`)?.scrollIntoView({ block: 'nearest' }); } if (e.key === 'Enter') { e.preventDefault(); if (opts[hi]) pick(opts[hi]); } }} /></div>
    <div ref={list} role="listbox" className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1 [scrollbar-color:#cbd5e1_transparent] [scrollbar-width:thin]">{opts.map((o, i) => { const [c, n] = split(o.label); const on = o.value === value; return <Fragment key={o.value}>
      {cats && o.category !== opts[i - 1]?.category && <p role="presentation" className="px-2.5 pb-1 pt-2 text-[11px] font-semibold text-muted">{title(o.category)}</p>}
      <button type="button" role="option" data-i={i} aria-selected={on} onMouseMove={() => setHi(i)} onClick={() => pick(o)} className={cn('flex min-h-9 w-full items-center gap-3 rounded-lg px-2.5 py-1.5 text-left', on ? 'bg-primary-soft' : i === hi && 'bg-slate-100', on && i === hi && 'ring-1 ring-inset ring-primary/25')}>
        <span className={cn('min-w-0 flex-1 font-medium leading-snug min-[480px]:truncate', docs && 'flex-none', on && 'text-primary')} title={n}>{n}</span>{coded && <span className={cn('num text-xs text-muted', docs ? 'min-w-0 flex-1 truncate text-right' : 'shrink-0', stock && 'hidden w-16 min-[480px]:block')}>{c}</span>}
        {stock && <span className={cn('num w-20 shrink-0 min-[480px]:w-28 text-right text-xs', o.available > 0 ? 'font-semibold text-emerald-700' : 'font-medium text-red-700')}>{o.available > 0 ? <>{o.available.toLocaleString('en-IN', { maximumFractionDigits: 1 })} <span className="font-normal text-muted">{o.uom}</span></> : 'Out of stock'}</span>}
        <Check className={cn('size-4 shrink-0 text-primary', !on && 'invisible')} aria-hidden="true" /></button></Fragment>; })}
      {loading && !opts.length && <div className="flex justify-center p-3"><Loader2 className="size-4 animate-spin text-muted" /></div>}{!loading && !opts.length && <p className="px-3 py-5 text-center text-muted">{err || (q ? `Nothing found for "${q}"` : 'Nothing to choose from')}</p>}</div>
  </Popover>;
}
