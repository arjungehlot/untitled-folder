import { zodResolver } from '@hookform/resolvers/zod';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Controller, useFieldArray, useForm, useWatch } from 'react-hook-form';
import { useNavigate, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import { Cell } from '@/components/Cell';
import { blankNum, defaultOf, FieldInput, fieldSchema, labelFrom, setPath, valueFrom } from '@/components/FieldInput';
import { clearOptions, LookupSelect } from '@/components/LookupSelect';
import { Button, Card, Checkbox, ErrorBox, Input, Loading, PageHeader } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { get, money, useFetch } from '@/lib/utils';
import type { LineCol, Resource } from '@/modules/types';
import { can } from '@/store/auth';

const emptyLine = (cols: LineCol[]) => Object.fromEntries(cols.map((c) => [c.name, c.defaultValue ?? (c.type === 'checkbox' ? false : '')]));
export function RecordForm({ res, id }: { res: Resource; id?: string }) {
  const { data, error, reload } = useFetch(id ? `/${res.api}/${id}` : null);
  if (error) return <ErrorBox message={error} retry={reload} />; if (id && !data) return <Loading />;
  return <Form key={id ?? 'new'} res={res} record={data} />;
}

function Form({ res, record }: { res: Resource; record: any }) {
  const nav = useNavigate(); const [sp] = useSearchParams(); const [fail, setFail] = useState(''); const idem = useRef(crypto.randomUUID()); const fields = useMemo(() => res.fields!.filter((f) => can(f.perm)), [res]); const L = res.lines;
  const schema = useMemo(() => z.any().superRefine((v, ctx) => {
    for (const f of fields) { if (f.when && !f.when(v)) continue; const r = fieldSchema(f).safeParse(get(v, f.name)); if (!r.success) ctx.addIssue({ code: 'custom', path: f.name.split('.'), message: r.error.issues[0].message }); }
    if (!L) return; const rows: any[] = v[L.name] ?? []; if (!L.optional && rows.length < (L.min ?? 1)) ctx.addIssue({ code: 'custom', path: [L.name, 'root'], message: L.min ? `Add at least ${L.min} lines` : 'Add at least one line' });
    rows.forEach((row, i) => { for (const c of L.columns) { if (c.required && c.type === 'lookup' && !row[c.name]) ctx.addIssue({ code: 'custom', path: [L.name, i, c.name], message: 'Required' }); if (c.type === 'number') { const n = blankNum(row[c.name]); if (c.required && n === undefined) ctx.addIssue({ code: 'custom', path: [L.name, i, c.name], message: 'Required' }); if (n !== undefined && n < 0) ctx.addIssue({ code: 'custom', path: [L.name, i, c.name], message: 'Cannot be negative' }); } } });
  }), [fields, L]);
  const defaults = useMemo(() => { const v: any = {}; for (const f of fields) setPath(v, f.name, record ? valueFrom(record, f) : sp.get(f.name) ?? defaultOf(f)); if (L) v[L.name] = record && !L.prefill ? record[L.name].map((r: any) => ({ ...Object.fromEntries(L.columns.map((c) => [c.name, r[c.name]?._id ?? r[c.name] ?? ''])), ...Object.fromEntries(L.columns.filter((c) => c.type === 'lookup').map((c) => [`${c.name}__label`, r[c.name]?.name ?? ''])), taxable: r.taxable })) : L.prefill || L.optional ? [] : Array.from({ length: L.min ?? 1 }, () => emptyLine(L.columns)); return v; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const { register, control, handleSubmit, setValue, formState: { errors, isSubmitting } } = useForm<any>({ resolver: zodResolver(schema as any), defaultValues: defaults });
  const values = useWatch({ control }) as any; const rows = useFieldArray({ control, name: L?.name ?? '_' }); const lineErr = L ? (errors[L.name] as any) : undefined;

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

  const save = handleSubmit(async (v) => {
    setFail(''); const body: any = record ? { __v: record.__v } : {};
    for (const f of fields) { if (f.when && !f.when(v)) continue; const x = get(v, f.name); setPath(body, f.name, f.type === 'number' ? blankNum(x) : x === '' ? undefined : x); }
    if (L) body[L.name] = v[L.name].map((r: any) => { const o: any = {}; for (const c of L.columns) if (c.type !== 'readonly') o[c.name] = c.type === 'number' ? blankNum(r[c.name]) : r[c.name] === '' ? undefined : r[c.name]; for (const k of ['item', 'poLine', 'grnLine', 'soLine', 'invoice', 'taxable']) if (r[k] !== undefined && r[k] !== '') o[k] = r[k]; return o; });
    try { const r = record ? await api.put(`/${res.api}/${record._id}`, body) : await api.post(`/${res.api}`, body, { headers: { 'Idempotency-Key': idem.current } }); clearOptions(); toast.success(`${res.singular} saved`); nav(res.noDetail ? res.path : `${res.path}/${r.data._id}`, { replace: true }); } catch (e) { setFail(errorText(e)); window.scrollTo({ top: 0 }); }
  });
  const sections = [...new Set(fields.map((f) => f.section ?? ''))]; const err = (n: string) => get(errors, n)?.message as string | undefined;
  return <form onSubmit={save} noValidate className="mx-auto max-w-6xl">
    <PageHeader title={record ? `Edit ${res.name?.(record) ?? record.no ?? res.singular.toLowerCase()}` : `New ${res.singular.toLowerCase()}`}><Button variant="outline" onClick={() => nav(-1)}>Cancel</Button><Button type="submit" loading={isSubmitting}>Save</Button></PageHeader>
    {fail && <div className="mb-4"><ErrorBox message={fail} /></div>}
    <div className="space-y-4">{sections.map((s) => <Card key={s} title={s || 'Details'}><div className="grid gap-x-4 gap-y-3.5 p-4 sm:grid-cols-2 lg:grid-cols-3">{fields.filter((f) => (f.section ?? '') === s && (!f.when || f.when(values))).map((f) => <FieldInput key={f.name} field={f} register={register} control={control} error={err(f.name)} value={get(values, f.name)} label={record && labelFrom(record, f)} disabled={!!record && f.lockOnEdit} />)}</div></Card>)}
      {L && <Card title={L.title} action={!L.prefill && <Button size="sm" variant="outline" onClick={() => rows.append(emptyLine(L.columns))}><Plus />Add line</Button>}>
        {L.hint && <p className="border-b px-4 py-2 text-muted">{L.hint}</p>}{preErr && <div className="p-3"><ErrorBox message={preErr} /></div>}{lineErr?.root?.message && <p role="alert" className="px-4 pt-3 text-red-600">{lineErr.root.message}</p>}
        {L.prefill && !rows.fields.length ? <p className="px-4 py-8 text-center text-muted">{pre === 'loading' ? 'Loading lines' : pre === 'done' ? (L.optional ? 'No open invoices. The full amount will be kept as an advance.' : 'Nothing is open on this document.') : `Choose the ${fields.filter((f) => L.prefill!.from.split('|').includes(f.name) && (!f.when || f.when(values))).map((f) => f.label.toLowerCase()).join(' or ')} first`}</p>
          : <div className="overflow-x-auto"><table className="w-full"><thead><tr className="bg-surface text-left text-xs font-semibold text-slate-600">{L.columns.map((c) => <th key={c.name} scope="col" className="whitespace-nowrap border-b px-2 py-2 first:pl-4">{c.label}{c.required && c.type !== 'readonly' && <span className="text-red-600"> *</span>}</th>)}{L.pricing && <th scope="col" className="border-b px-2 py-2 text-right">Amount</th>}<th className="w-10 border-b"><span className="sr-only">Remove</span></th></tr></thead>
            <tbody>{rows.fields.map((row, i) => { const item = values[L.name]?.[i]; const priced = tot?.lines.find((x: any) => x.item === item?.item); return <tr key={row.id} className="align-top">{L.columns.map((c) => { const n = `${L.name}.${i}.${c.name}`; const e = lineErr?.[i]?.[c.name]?.message as string | undefined; const aria = `${c.label}, line ${i + 1}`;
              return <td key={c.name} className={`border-b border-slate-100 px-2 py-1.5 first:pl-4 ${c.width ?? (c.type === 'number' ? 'min-w-28' : c.type === 'text' ? 'min-w-32' : '')}`}>
                {c.type === 'readonly' ? <div className="flex h-8.5 items-center"><Cell row={item ?? {}} name={c.name} type={c.cell} /></div> : c.type === 'checkbox' ? <div className="flex h-8.5 items-center"><Controller name={n} control={control} render={({ field }) => <Checkbox aria-label={aria} checked={!!field.value} onCheckedChange={(v) => field.onChange(v === true)} />} /></div>
                  : c.type === 'lookup' ? <Controller name={n} control={control} render={({ field }) => <LookupSelect ariaLabel={aria} type={c.lookup!} params={c.params} value={field.value} label={item?.[`${c.name}__label`]} invalid={!!e} onChange={(v, o) => { field.onChange(v); if (o) { setValue(`${L.name}.${i}.taxable`, undefined); if (L.columns.some((x) => x.name === 'rate')) setValue(`${L.name}.${i}.rate`, (L.pricing === 'sale' ? o.sellingPrice : o.purchaseRate) || ''); } }} />} />
                  : <Input aria-label={aria} aria-invalid={!!e} type={c.type === 'number' ? 'number' : 'text'} step="any" className={c.type === 'number' ? 'text-right' : ''} {...register(n)} />}{e && <p className="mt-0.5 text-xs text-red-600">{e}</p>}</td>; })}
              {L.pricing && <td className="num border-b border-slate-100 px-2 py-3.5 text-right">{priced ? money(priced.amount) : '-'}</td>}<td className="border-b border-slate-100 pr-2 pt-2">{(!L.prefill || rows.fields.length > 1) && !(L.prefill && L.optional) && <Button variant="ghost" size="iconSm" aria-label={`Remove line ${i + 1}`} onClick={() => rows.remove(i)}><Trash2 /></Button>}</td></tr>; })}</tbody></table></div>}
        {L.pricing && tot && <Totals d={tot} />}</Card>}</div>
  </form>;
}
export function Totals({ d }: { d: any }) {
  return <dl className="ml-auto w-full max-w-xs space-y-1.5 p-4">{[['Gross amount', d.subTotal], ['Discount', d.discountTotal], ['Non-taxable', d.nonTaxableAmount], ['Taxable', d.taxableAmount], [`VAT ${d.vatRate}%`, d.vatAmount]].map(([k, v]) => <div key={k} className="flex justify-between"><dt className="text-muted">{k}</dt><dd className="num">{money(v)}</dd></div>)}<div className="flex justify-between border-t pt-1.5 text-sm font-semibold"><dt>Total (NPR)</dt><dd className="num">{money(d.total)}</dd></div></dl>;
}
