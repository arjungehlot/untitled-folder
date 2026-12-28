import { Controller, type Control, type FieldValues, type UseFormRegister } from 'react-hook-form';
import { z } from 'zod';
import { Checkbox, Field as Wrap, Input, Select, Textarea } from '@/components/ui';
import { LookupSelect, type Option } from '@/components/LookupSelect';
import { bs, get, title, todayIso } from '@/lib/utils';
import type { Field } from '@/modules/types';

export const blankNum = (v: unknown) => (v === '' || v === null || v === undefined || Number.isNaN(v) ? undefined : Number(v));
/** Builds the client-side check. The server repeats every rule and has the final say. */
export function fieldSchema(f: Field): z.ZodType {
  if (f.type === 'checkbox') return z.boolean().optional();
  if (f.type === 'number') { let n = z.number({ error: 'Enter a number' }); if (f.int) n = n.int('Whole numbers only'); if (f.min !== undefined) n = f.required ? n.min(f.min, `Must be at least ${f.min}`) : n.min(f.min, `Must be at least ${f.min}`); if (f.max !== undefined) n = n.max(f.max, `Must be at most ${f.max}`); return z.preprocess(blankNum, f.required ? n : n.optional()); }
  const s = z.string({ error: 'Required' }).trim(); const e = f.type === 'email' ? z.union([z.literal(''), z.email('Enter a valid email')]) : s;
  return z.preprocess((v) => v ?? '', f.required ? s.min(1, f.type === 'lookup' || f.type === 'select' ? 'Please choose a value' : 'Required') : e);
}
export function setPath(o: any, path: string, v: unknown) { const k = path.split('.'); let c = o; for (const x of k.slice(0, -1)) c = c[x] ??= {}; c[k.at(-1)!] = v; }
export const defaultOf = (f: Field) => (f.defaultValue === 'today' ? todayIso() : f.defaultValue ?? (f.type === 'checkbox' ? false : ''));

export function FieldInput({ field: f, register, control, error, disabled, label, onPick, value }: { field: Field; register: UseFormRegister<any>; control: Control<FieldValues, any, any>; error?: string; disabled?: boolean; label?: string; onPick?: (o?: Option) => void; value?: unknown }) {
  const id = `f-${f.name}`; const inv = !!error;
  if (f.type === 'checkbox') return <div className="flex min-h-9 items-center gap-2 min-[420px]:mt-5"><Controller name={f.name} control={control} render={({ field }) => <Checkbox id={id} checked={!!field.value} onCheckedChange={(v) => field.onChange(v === true)} disabled={disabled} />} /><label htmlFor={id} className="font-medium text-slate-700">{f.label}</label></div>;
  return <Wrap label={f.label} required={f.required} error={error} htmlFor={id} className={f.wide ? 'col-span-full' : ''} hint={f.type === 'date' && value ? `${bs(value)} BS${f.hint ? `. ${f.hint}` : ''}` : f.hint}>
    {f.type === 'textarea' ? <Textarea id={id} rows={1} className="max-h-40 [field-sizing:content]" aria-invalid={inv} disabled={disabled} {...register(f.name)} />
      : f.type === 'select' ? <Select id={id} aria-invalid={inv} disabled={disabled} {...register(f.name)}>{!f.required && <option value="">None</option>}{f.options!.map((o) => <option key={o} value={o}>{title(o)}</option>)}</Select>
      : f.type === 'lookup' ? <Controller name={f.name} control={control} render={({ field }) => <LookupSelect id={id} type={f.lookup!} params={f.params} value={field.value} label={label} invalid={inv} disabled={disabled} clearable={!f.required} onChange={(v, o) => { field.onChange(v); onPick?.(o); }} />} />
      : <Input id={id} aria-invalid={inv} disabled={disabled} type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : f.type === 'month' ? 'month' : 'text'} step={f.type === 'number' ? 'any' : undefined} inputMode={f.type === 'number' ? 'decimal' : undefined} {...register(f.name)} />}
  </Wrap>;
}
export const valueFrom = (r: any, f: Field) => { const v = get(r, f.name); if (f.type === 'lookup') return v?._id ?? v ?? ''; if (f.type === 'date') return v ? String(v).slice(0, 10) : ''; return v ?? (f.type === 'checkbox' ? false : ''); };
export const labelFrom = (r: any, f: Field) => { const v = get(r, f.name); return v && typeof v === 'object' ? [v.code ?? v.no ?? v.batchNo, v.name].filter(Boolean).join(' · ') : undefined; };
