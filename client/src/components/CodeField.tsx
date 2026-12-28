import { RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { UseFormRegister, UseFormSetValue } from 'react-hook-form';
import { Field as Wrap, Input } from '@/components/ui';
import { api } from '@/lib/api';
import { CODES, nextCode } from '@/modules/codes';
import type { Field } from '@/modules/types';

/** A code that fills itself in and follows the category, name or type, until the person writes their own. */
export function CodeField({ field: f, api: path, values, setValue, register, error }: { field: Field; api: string; values: any; setValue: UseFormSetValue<any>; register: UseFormRegister<any>; error?: string }) {
  const [used, setUsed] = useState<string[] | null>(null); const mine = useRef(false); const [own, setOwn] = useState(false); const id = `f-${f.name}`;
  // Without the list of used codes the field stays an ordinary one, filled in by hand.
  useEffect(() => { let live = true; api.get<string[]>(`/${path}/codes`).then((r) => { if (live && Array.isArray(r.data)) setUsed(r.data); }).catch(() => undefined); return () => { live = false; }; }, [path]);
  const rule = CODES[path](values); const made = used ? nextCode(used, rule) : '';
  useEffect(() => { if (made && !mine.current) setValue(f.name, made, { shouldValidate: !!error }); }, [made]); // eslint-disable-line react-hooks/exhaustive-deps
  const again = () => { mine.current = false; setOwn(false); setValue(f.name, made, { shouldValidate: true }); };
  return <Wrap label={f.label} required={f.required} error={error} htmlFor={id} hint={!used ? undefined : own ? 'Your own code' : rule.note}>
    <div className="relative"><Input id={id} data-auto="" aria-invalid={!!error} className="num pr-16 font-medium uppercase placeholder:normal-case" {...register(f.name, { onChange: () => { mine.current = true; setOwn(true); }, setValueAs: (v: unknown) => (typeof v === 'string' ? v.trim().toUpperCase() : v) })} />
      {used && (own ? <button type="button" onClick={again} title={`Use ${made}`} aria-label={`Use the automatic code ${made}`} className="absolute inset-y-1 right-1 flex items-center gap-1 rounded-md px-2 text-[11px] font-semibold text-primary hover:bg-primary-soft"><RefreshCw className="size-3" aria-hidden="true" />Auto</button> : <span className="pointer-events-none absolute inset-y-0 right-2 my-auto h-5 rounded-full bg-emerald-50 px-2 text-[11px] font-semibold leading-5 text-emerald-800">Auto</span>)}</div></Wrap>;
}
