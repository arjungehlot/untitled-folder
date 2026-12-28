import { zodResolver } from '@hookform/resolvers/zod';
import { Plus, Trash2 } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Controller, useFieldArray, useForm, useWatch } from 'react-hook-form';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import { Cell } from '@/components/Cell';
import { blankNum, defaultOf, FieldInput, fieldSchema, labelFrom, setPath, valueFrom } from '@/components/FieldInput';
import { FormPart, formPlace, FormShell, useFormHost } from '@/components/FormShell';
import { CountUp } from '@/components/CountUp';
import { PartyPanel, partyOf, type Usual } from '@/components/PartyPanel';
import { clearOptions, loadOptions, LookupSelect } from '@/components/LookupSelect';
import { Button, Checkbox, ErrorBox, Input, Loading } from '@/components/ui';
import { CodeField } from '@/components/CodeField';
import { api, errorText } from '@/lib/api';
import { cn, get, money, qty, useFetch } from '@/lib/utils';
import { CODES, UNIT } from '@/modules/codes';
import type { LineCol, Resource } from '@/modules/types';
import { can } from '@/store/auth';

const emptyLine = (cols: LineCol[]) => Object.fromEntries(cols.map((c) => [c.name, c.defaultValue ?? (c.type === 'checkbox' ? false : '')]));
/** A row nobody filled in. It is left out when the form is saved. */
const blankLine = (cols: LineCol[], r: any) => cols.every((c) => c.type === 'readonly' || c.type === 'checkbox' || r?.[c.name] === undefined || r[c.name] === '' || (c.defaultValue !== undefined && String(r[c.name]) === String(c.defaultValue)));
export function RecordForm({ res, id }: { res: Resource; id?: string }) {
  const { data, error, reload } = useFetch(id ? `/${res.api}/${id}` : null);
  if (error || (id && !data)) return <FormShell place={formPlace(res)} path={res.path} title={`Edit ${res.singular.toLowerCase()}`}>{error ? <ErrorBox message={error} retry={reload} /> : <Loading />}</FormShell>;
  return <Form key={id ?? 'new'} res={res} record={data} />;
}

function Form({ res, record }: { res: Resource; record: any }) {
  const host = useFormHost(); const place = formPlace(res); const [sp] = useSearchParams(); const [fail, setFail] = useState(''); const idem = useRef(crypto.randomUUID()); const fields = useMemo(() => res.fields!.filter((f) => can(f.perm)), [res]); const L = res.lines;
  const schema = useMemo(() => z.any().superRefine((v, ctx) => {
    for (const f of fields) { if (f.when && !f.when(v)) continue; const r = fieldSchema(f).safeParse(get(v, f.name)); if (!r.success) ctx.addIssue({ code: 'custom', path: f.name.split('.'), message: r.error.issues[0].message }); }
    if (!L) return; const all: any[] = v[L.name] ?? []; const some = L.prefill ? all : all.filter((r) => !blankLine(L.columns, r)); const rows = some.length >= (L.min ?? (L.optional ? 0 : 1)) ? some : all; if (!L.optional && rows.length < (L.min ?? 1)) ctx.addIssue({ code: 'custom', path: [L.name, 'root'], message: L.min ? `Add at least ${L.min} lines` : 'Add at least one line' });
    all.forEach((row, i) => { if (!rows.includes(row)) return; for (const c of L.columns) { if (c.required && c.type === 'lookup' && !row[c.name]) ctx.addIssue({ code: 'custom', path: [L.name, i, c.name], message: 'Required' }); if (c.type === 'number') { const n = blankNum(row[c.name]); if (c.required && n === undefined) ctx.addIssue({ code: 'custom', path: [L.name, i, c.name], message: 'Required' }); if (n !== undefined && n < 0) ctx.addIssue({ code: 'custom', path: [L.name, i, c.name], message: 'Cannot be negative' }); } } });
  }), [fields, L]);
  const defaults = useMemo(() => { const v: any = {}; for (const f of fields) setPath(v, f.name, record ? valueFrom(record, f) : sp.get(f.name) ?? defaultOf(f)); if (L) v[L.name] = record && !L.prefill ? record[L.name].map((r: any) => ({ ...Object.fromEntries(L.columns.map((c) => [c.name, r[c.name]?._id ?? r[c.name] ?? ''])), ...Object.fromEntries(L.columns.filter((c) => c.type === 'lookup').map((c) => [`${c.name}__label`, r[c.name]?.name ?? ''])), taxable: r.taxable, uom: r.item?.uom })) : L.prefill || L.optional ? [] : Array.from({ length: L.min ?? 1 }, () => emptyLine(L.columns)); return v; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const { register, control, handleSubmit, setValue, formState: { errors, isSubmitting, dirtyFields } } = useForm<any>({ resolver: zodResolver(schema as any), defaultValues: defaults });
  const values = useWatch({ control }) as any; const rows = useFieldArray({ control, name: L?.name ?? '_' }); const lineErr = L ? (errors[L.name] as any) : undefined;

  // A new item starts with the usual unit of its category. A unit the person chose is left alone.
  const cat = !record && res.api === 'items' ? values.category : undefined; useEffect(() => { if (cat && UNIT[cat] && !dirtyFields.uom) setValue('uom', UNIT[cat]); }, [cat]); // eslint-disable-line react-hooks/exhaustive-deps

  // Lines that come from a purchase order, goods receipt or sales order are loaded from the server.
  const src = L?.prefill ? L.prefill.from.split('|').map((k) => { const f = fields.find((x) => x.name === k); return !f?.when || f.when(values) ? values[k] : ''; }).find(Boolean) : undefined; const [pre, setPre] = useState<'idle' | 'loading' | 'done'>('idle'); const [preErr, setPreErr] = useState(''); const extra = JSON.stringify(L?.prefill?.params?.(values) ?? {});
  useEffect(() => {
    if (!L?.prefill) return; if (!src) { rows.replace([]); setPre('idle'); return; } let live = true; setPre('loading'); setPreErr('');
    api.get(`/prefill/${L.prefill.type}/${src}`, { params: JSON.parse(extra) }).then((r) => { if (!live) return; const saved: any[] = record?.[L.name] ?? []; rows.replace(r.data.lines.map((n: any) => { const s = saved.find((x) => (n.invoice ? x.invoice === n.invoice : (x.item?._id ?? x.item) === n.item)); const base = { ...emptyLine(L.columns), ...n }; return s ? { ...base, ...Object.fromEntries(L.columns.filter((c) => c.type !== 'readonly' && s[c.name] !== undefined).map((c) => [c.name, s[c.name]])) } : record && !n.invoice ? { ...base, ...(n.qty !== undefined ? { qty: 0 } : {}), ...(n.receivedQty !== undefined ? { receivedQty: 0 } : {}) } : base; })); setPre('done'); }).catch((e) => live && (setPreErr(errorText(e)), setPre('idle')));
    return () => { live = false; };
  }, [src, extra]); // eslint-disable-line react-hooks/exhaustive-deps

  // Totals are priced by the server with the same code that saves the document.
  const [tot, setTot] = useState<any>(null); const priceKey = L?.pricing ? JSON.stringify((values[L.name] ?? []).filter((l: any) => l.item && blankNum(l.qty)! > 0).map((l: any) => ({ item: l.item, qty: blankNum(l.qty), rate: blankNum(l.rate), discountPct: blankNum(l.discountPct) ?? 0 }))) : '[]';
  useEffect(() => { if (!L?.pricing || priceKey === '[]') { setTot(null); return; } let live = true; const t = setTimeout(() => { api.post('/price-lines', { side: L.pricing, lines: JSON.parse(priceKey) }).then((r) => live && setTot(r.data)).catch(() => live && setTot(null)); }, 350); return () => { live = false; clearTimeout(t); }; }, [priceKey, L?.pricing]);

  // Stock for every line, also for lines that were not chosen from the list.
  const [stock, setStock] = useState<Record<string, number>>({}); useEffect(() => { if (L?.pricing !== 'sale') return; let live = true; loadOptions('items', L.columns.find((c) => c.name === 'item')?.params).then((o) => live && setStock(Object.fromEntries(o.map((x) => [x.value, x.available])))).catch(() => undefined); return () => { live = false; }; }, [L]);

  const save = handleSubmit(async (v) => {
    setFail(''); const body: any = record ? { __v: record.__v } : {};
    for (const f of fields) { if (f.when && !f.when(v)) continue; const x = get(v, f.name); setPath(body, f.name, f.type === 'number' ? blankNum(x) : x === '' ? undefined : x); }
    if (L) body[L.name] = v[L.name].filter((r: any) => L.prefill || !blankLine(L.columns, r)).map((r: any) => { const o: any = {}; for (const c of L.columns) if (c.type !== 'readonly') o[c.name] = c.type === 'number' ? blankNum(r[c.name]) : r[c.name] === '' ? undefined : r[c.name]; for (const k of ['item', 'poLine', 'grnLine', 'soLine', 'invoice', 'taxable']) if (r[k] !== undefined && r[k] !== '') o[k] = r[k]; return o; });
    try { const r = record ? await api.put(`/${res.api}/${record._id}`, body) : await api.post(`/${res.api}`, body, { headers: { 'Idempotency-Key': idem.current } }); clearOptions(); toast.success(`${res.singular} saved`); host.done(r.data._id); } catch (e) { setFail(errorText(e)); }
  });
  const sections = [...new Set(fields.map((f) => f.section ?? ''))]; const err = (n: string) => get(errors, n)?.message as string | undefined;
  // Lines filled in from a source document do not count as something the person typed.
  const dirty = Object.keys(dirtyFields).some((k) => !(L?.prefill && k === L.name));
  /** Puts an item this customer or supplier often trades on the first empty line, or on a new one, ready for the quantity. */
  const addUsual = (u: Usual) => { const line = { ...emptyLine(L!.columns), item: u.item._id, item__label: [u.item.code, u.item.name].filter(Boolean).join(' · '), rate: u.rate, uom: u.item.uom }; const at = (values[L!.name] ?? []).findIndex((r: any) => blankLine(L!.columns, r)); if (at < 0) rows.append(line, { shouldFocus: false }); else rows.update(at, line); const i = at < 0 ? rows.fields.length : at; setTimeout(() => document.querySelector<HTMLElement>(`[name="${L!.name}.${i}.qty"]`)?.focus(), 40); };
  const party = partyOf(res, values); const numbered = !record && res.columns.some((c) => c.key === 'no' || c.key === 'batchNo'); const filledRows = L ? (values[L.name] ?? []).filter((r: any) => !blankLine(L.columns, r)).length : 0; const sale = L?.pricing === 'sale';
  const cell = 'border-b border-r border-slate-200 align-top last:border-r-0'; const head = 'whitespace-nowrap border-b border-r border-slate-200 px-2.5 py-1.5 last:border-r-0';
  return <FormShell place={place} wide={!!party} path={res.path} title={record ? `Edit ${res.name?.(record) ?? record.no ?? res.singular.toLowerCase()}` : `New ${res.singular.toLowerCase()}`} sub={numbered ? 'The number is given when you save' : res.title} fail={fail} dirty={dirty} busy={isSubmitting} saveLabel={L && !record ? `Save ${res.singular.toLowerCase()}` : 'Save'} onSubmit={save} summary={L?.pricing && <TotalStrip d={tot} />}>
    <div className={cn(!party && 'space-y-3', party && 'grid gap-x-4 gap-y-3 lg:grid-cols-[minmax(0,1fr)_17rem] lg:grid-rows-[auto_1fr]')}>
    <div className="min-w-0">{sections.map((s, i) => <FormPart key={s} title={s || (i ? 'Details' : undefined)}><div className={cn('grid items-start gap-x-3 gap-y-2.5', place === 'side' ? 'min-[420px]:grid-cols-2' : 'min-[420px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4')}>{fields.filter((f) => (f.section ?? '') === s && (!f.when || f.when(values))).map((f) => f.name === 'code' && !record && CODES[res.api] ? <CodeField key={f.name} field={f} api={res.api} values={values} setValue={setValue} register={register} error={err(f.name)} /> : <FieldInput key={f.name} field={f} register={register} control={control} error={err(f.name)} value={get(values, f.name)} label={record && labelFrom(record, f)} disabled={!!record && f.lockOnEdit} />)}</div></FormPart>)}</div>
    {party && <aside className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1"><PartyPanel party={party} total={tot?.total ?? 0} added={L?.pricing ? (values[L.name] ?? []).map((r: any) => r.item) : []} onAdd={L?.pricing ? addUsual : undefined} /></aside>}
      {L && <div className="min-w-0"><FormPart title={L.title} action={filledRows > 0 && <span className="text-xs text-muted">{filledRows} {filledRows === 1 ? 'line' : 'lines'}</span>}><div className="overflow-hidden rounded-xl border border-slate-300/80">
        {L.hint && <p className="border-b bg-white px-3 py-1.5 text-xs text-muted">{L.hint}</p>}{preErr && <div className="p-3"><ErrorBox message={preErr} /></div>}{lineErr?.root?.message && <p role="alert" className="border-b bg-red-50 px-3 py-1.5 text-red-700">{lineErr.root.message}</p>}
        {L.prefill && !rows.fields.length ? <p className="px-4 py-6 text-center text-muted">{pre === 'loading' ? 'Loading lines' : pre === 'done' ? (L.optional ? 'No open invoices. The full amount will be kept as an advance.' : 'Nothing is open on this document.') : `Choose the ${fields.filter((f) => L.prefill!.from.split('|').includes(f.name) && (!f.when || f.when(values))).map((f) => f.label.toLowerCase()).join(' or ')} first`}</p>
          : <div className="relative overflow-x-auto"><table className="sheet w-full border-separate border-spacing-0"><thead><tr className="bg-slate-100/80 text-left text-xs font-semibold text-slate-600"><th scope="col" className={cn(head, 'w-9 text-center')}><span className="sr-only">Line</span>#</th>{L.columns.map((c) => <Fragment key={c.name}><th scope="col" className={cn(head, (c.type === 'number' || c.cell === 'qty' || c.cell === 'money') && 'text-right')}>{c.label}{c.required && c.type !== 'readonly' && <span className="text-red-600"> *</span>}</th>{L.pricing && c.name === 'item' && <th scope="col" className={cn(head, 'text-right')}>{sale ? 'In stock' : 'Unit'}</th>}</Fragment>)}{L.pricing && <th scope="col" className={cn(head, 'text-right')}>Amount</th>}<th className={cn(head, 'w-9 px-0')}><span className="sr-only">Remove</span></th></tr></thead>
            <tbody>{rows.fields.map((row, i) => { const item = values[L.name]?.[i]; const priced = tot?.lines.find((x: any) => x.item === item?.item); const left = item?.stock ?? stock[item?.item]; const short = sale && left !== undefined && (blankNum(item.qty) ?? 0) > left; return <tr key={row.id} className="line-in bg-white focus-within:bg-blue-50/40"><td className={cn(cell, 'num pt-2.5 text-center text-xs text-muted')}>{i + 1}</td>{L.columns.map((c) => { const n = `${L.name}.${i}.${c.name}`; const e = lineErr?.[i]?.[c.name]?.message as string | undefined; const aria = `${c.label}, line ${i + 1}`;
              return <Fragment key={c.name}><td className={cn(cell, 'p-0.5', c.width ?? (c.type === 'number' ? 'min-w-24' : c.type === 'text' ? 'min-w-32' : ''))}>
                {c.type === 'readonly' ? <div className={cn('flex h-9 items-center px-2', (c.cell === 'qty' || c.cell === 'money') && 'justify-end')}><Cell row={item ?? {}} name={c.name} type={c.cell} /></div> : c.type === 'checkbox' ? <div className="flex h-9 items-center px-2"><Controller name={n} control={control} render={({ field }) => <Checkbox aria-label={aria} checked={!!field.value} onCheckedChange={(v) => field.onChange(v === true)} />} /></div>
                  : c.type === 'lookup' ? <Controller name={n} control={control} render={({ field }) => <LookupSelect ariaLabel={aria} type={c.lookup!} params={c.params} value={field.value} label={item?.[`${c.name}__label`]} placeholder={`Choose ${c.label.toLowerCase()}`} invalid={!!e} onChange={(v, o) => { field.onChange(v); if (o) { setValue(`${L.name}.${i}.taxable`, undefined); setValue(`${L.name}.${i}.uom`, o.uom); setValue(`${L.name}.${i}.stock`, o.available); if (L.columns.some((x) => x.name === 'rate')) setValue(`${L.name}.${i}.rate`, (L.pricing === 'sale' ? o.sellingPrice : o.purchaseRate) || ''); } }} />} />
                  : <Input aria-label={aria} aria-invalid={!!e || (short && c.name === 'qty')} type={c.type === 'number' ? 'number' : 'text'} step="any" className={c.type === 'number' ? 'num text-right' : ''} {...register(n)} />}{e && <p className="px-2 pb-1 text-xs text-red-600">{e}</p>}</td>
                {L.pricing && c.name === 'item' && <td className={cn(cell, 'num whitespace-nowrap px-2.5 pt-2.5 text-right text-xs', short ? 'font-semibold text-red-700' : 'text-muted')}>{sale && left !== undefined ? <>{qty(Math.round(left * 10) / 10)} {item.uom}</> : item?.uom ?? '-'}{short && <span className="block font-normal">Not enough</span>}</td>}</Fragment>; })}
              {L.pricing && <td className={cn(cell, 'num whitespace-nowrap px-2.5 pt-2.5 text-right font-semibold')}>{priced ? money(priced.amount) : <span className="font-normal text-slate-400">0.00</span>}</td>}<td className={cn(cell, 'px-1 pt-1.5 text-center')}>{(!L.prefill || rows.fields.length > 1) && !(L.prefill && L.optional) && <Button variant="ghost" size="iconSm" aria-label={`Remove line ${i + 1}`} title="Remove line" className="hover:bg-red-50 hover:text-red-700" onClick={() => (rows.fields.length > 1 || L.prefill || L.optional ? rows.remove(i) : rows.replace([emptyLine(L.columns)]))}><Trash2 /></Button>}</td></tr>; })}</tbody></table></div>}
        {!L.prefill && <button type="button" onClick={(e) => { const sheet = e.currentTarget.parentElement; rows.append(emptyLine(L.columns), { shouldFocus: false }); setTimeout(() => sheet?.querySelector<HTMLElement>('tbody tr:last-child .control')?.focus(), 30); }} className="flex h-9 w-full items-center gap-1.5 bg-slate-50/80 px-3 text-[13px] font-medium text-primary hover:bg-primary-soft"><Plus className="size-4" aria-hidden="true" />Add line</button>}
        </div></FormPart></div>}</div>
  </FormShell>;
}
/** The running total of a form in one line, always in view beside the Save button. */
function TotalStrip({ d }: { d: any }) {
  if (!d) return <p className="text-muted">Add an item and quantity to see the total</p>;
  return <dl className="flex flex-wrap items-end gap-x-5 gap-y-1">{([['Gross', d.subTotal], ['Discount', d.discountTotal], ['Non-taxable', d.nonTaxableAmount], [`VAT ${d.vatRate}%`, d.vatAmount]] as const).filter(([k, v]) => v || k === 'Gross').map(([k, v]) => <div key={k}><dt className="text-[11px] text-muted">{k}</dt><dd className="num font-medium">{money(v)}</dd></div>)}<div className="sm:border-l sm:pl-5"><dt className="text-[11px] text-muted">Total (NPR)</dt><dd className="display num text-xl font-semibold leading-none"><CountUp to={d.total} format={money} ms={450} /></dd></div></dl>;
}
