import { zodResolver } from '@hookform/resolvers/zod';
import { useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import { blankNum, defaultOf, FieldInput, fieldSchema } from '@/components/FieldInput';
import { clearOptions } from '@/components/LookupSelect';
import { Button, ErrorBox, Modal } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import type { Action, Resource } from '@/modules/types';
import { can } from '@/store/auth';

export function ActionButtons({ res, record, reload }: { res: Resource; record: any; reload: () => void }) {
  const [open, setOpen] = useState<Action | null>(null); const [busy, setBusy] = useState(''); const nav = useNavigate();
  const run = async (a: Action, body: any = {}) => { const r = await api.post(`/${res.api}/${record._id}/${a.name}`, body); clearOptions(); const st = r.data.record?.status; toast.success(st === 'pending' ? 'Sent for approval' : `${a.label}: done`); if (a.goto && r.data.created) nav(`${a.goto}/${r.data.created._id}`); else reload(); };
  const click = async (a: Action) => { if (a.fields || a.confirm) return setOpen(a); setBusy(a.name); try { await run(a); } catch (e) { toast.error(errorText(e)); } finally { setBusy(''); } };
  return <>{(res.actions ?? []).filter((a) => can(a.perm) && (!a.when || a.when(record))).map((a) => <Button key={a.name} variant={a.variant ?? 'primary'} loading={busy === a.name} onClick={() => void click(a)}>{a.label}</Button>)}{open && <ActionDialog action={open} onClose={() => setOpen(null)} onRun={(b) => run(open, b)} />}</>;
}
export function ActionDialog({ action: a, onClose, onRun }: { action: Pick<Action, 'label' | 'fields' | 'confirm' | 'variant'>; onClose: () => void; onRun: (b: any) => Promise<void> }) {
  const fields = a.fields ?? []; const [fail, setFail] = useState(''); const schema = useMemo(() => z.any().superRefine((v, c) => { for (const f of fields) { const r = fieldSchema(f).safeParse(v[f.name]); if (!r.success) c.addIssue({ code: 'custom', path: [f.name], message: r.error.issues[0].message }); } }), [fields]);
  const { register, control, handleSubmit, formState: { errors, isSubmitting } } = useForm<any>({ resolver: zodResolver(schema as any), defaultValues: Object.fromEntries(fields.map((f) => [f.name, defaultOf(f)])) }); const v = useWatch({ control }) as any;
  const go = handleSubmit(async (x) => { setFail(''); try { await onRun(Object.fromEntries(fields.map((f) => [f.name, f.type === 'number' ? blankNum(x[f.name]) : x[f.name] === '' ? undefined : x[f.name]]))); onClose(); } catch (e) { setFail(errorText(e)); } });
  return <Modal open onClose={onClose} title={a.label} description={a.confirm} footer={<><Button variant="outline" onClick={onClose}>Back</Button><Button variant={a.variant === 'dangerOutline' ? 'danger' : 'primary'} loading={isSubmitting} onClick={() => void go()}>{a.label}</Button></>}>{fail && <div className="mb-3"><ErrorBox message={fail} /></div>}{fields.length > 0 && <form onSubmit={go} className="grid gap-3.5 sm:grid-cols-2 [&>.sm\:col-span-2]:lg:col-span-2">{fields.map((f) => <FieldInput key={f.name} field={f} register={register} control={control} error={errors[f.name]?.message as string} value={v[f.name]} />)}<button type="submit" hidden /></form>}</Modal>;
}
