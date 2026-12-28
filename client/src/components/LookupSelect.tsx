import { Check, ChevronsUpDown, Loader2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Popover } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { cn } from '@/lib/utils';

export interface Option { value: string; label: string; [k: string]: any }
const cache = new Map<string, { at: number; p: Promise<Option[]> }>();
/** Short cache so a form with many rows asks the server once. */
export function loadOptions(type: string, params: Record<string, string> = {}) {
  const k = JSON.stringify([type, params]); const c = cache.get(k); if (c && Date.now() - c.at < 15000) return c.p;
  const p = api.get<Option[]>(`/lookups/${type}`, { params }).then((r) => r.data).catch((e) => { cache.delete(k); throw e; }); cache.set(k, { at: Date.now(), p }); return p;
}
export const clearOptions = () => cache.clear();

interface Props { type: string; params?: Record<string, string>; value?: string; label?: string; onChange: (v: string, o?: Option) => void; disabled?: boolean; invalid?: boolean; id?: string; placeholder?: string; ariaLabel?: string; clearable?: boolean }
export function LookupSelect({ type, params, value, label, onChange, disabled, invalid, id, placeholder = 'Choose', ariaLabel, clearable }: Props) {
  const [open, setOpen] = useState(false); const [q, setQ] = useState(''); const [opts, setOpts] = useState<Option[]>([]); const [loading, setLoading] = useState(false); const [err, setErr] = useState(''); const [hi, setHi] = useState(0); const key = JSON.stringify(params ?? {}); const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open && !value) return; let live = true;
    const t = setTimeout(() => { setLoading(true); setErr(''); loadOptions(type, { ...JSON.parse(key), ...(q ? { q } : {}) }).then((o) => { if (live) { setOpts(o); setHi(0); } }).catch((e) => live && setErr(errorText(e))).finally(() => live && setLoading(false)); }, q ? 200 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [open, type, key, q, value]);
  const cur = opts.find((o) => o.value === value); const [kept, setKept] = useState(label); useEffect(() => { if (cur) setKept(cur.label); }, [cur]); useEffect(() => { if (label) setKept(label); }, [label]);
  const pick = (o: Option) => { setKept(o.label); onChange(o.value, o); setOpen(false); setQ(''); };
  return <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) setQ(''); }} className="w-[max(var(--radix-popover-trigger-width),16rem)]" trigger={
    <button type="button" id={id} role="combobox" aria-expanded={open} aria-label={ariaLabel} aria-invalid={invalid} disabled={disabled} className="control flex items-center justify-between gap-2 text-left"><span className={cn('truncate', !value && 'text-slate-400')}>{value ? kept ?? 'Selected' : placeholder}</span>
      {clearable && value && !disabled ? <span role="button" tabIndex={-1} aria-label="Clear" onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); onChange(''); }}><X className="size-3.5 text-muted" /></span> : <ChevronsUpDown className="size-3.5 shrink-0 text-muted" />}</button>}>
    <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search options" className="h-9 w-full border-b px-3 outline-none" onKeyDown={(e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = Math.max(0, Math.min(opts.length - 1, hi + (e.key === 'ArrowDown' ? 1 : -1))); setHi(n); list.current?.children[n]?.scrollIntoView({ block: 'nearest' }); } if (e.key === 'Enter') { e.preventDefault(); if (opts[hi]) pick(opts[hi]); } }} />
    <div ref={list} role="listbox" className="max-h-60 overflow-y-auto p-1">{opts.map((o, i) => <button key={o.value} type="button" role="option" aria-selected={o.value === value} onMouseEnter={() => setHi(i)} onClick={() => pick(o)} className={cn('flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left', i === hi && 'bg-slate-100')}><span>{o.label}{o.available !== undefined && <span className="block text-xs text-muted">{o.available.toLocaleString('en-IN')} {o.uom} available</span>}</span>{o.value === value && <Check className="size-4 text-primary" />}</button>)}
      {loading && !opts.length && <div className="flex justify-center p-3"><Loader2 className="size-4 animate-spin text-muted" /></div>}{!loading && !opts.length && <p className="p-3 text-center text-muted">{err || 'Nothing to choose from'}</p>}</div>
  </Popover>;
}
