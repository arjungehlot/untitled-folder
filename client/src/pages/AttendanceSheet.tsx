import { CalendarCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button, ErrorBox, Input, Loading, Modal } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { bs, cn, title, todayIso, useFetch } from '@/lib/utils';
import { can } from '@/store/auth';

const ST = ['present', 'half_day', 'absent', 'leave', 'holiday'];
export function AttendanceButton({ reload }: { reload: () => void }) { const [open, setOpen] = useState(false); if (!can('hr:create')) return null; return <><Button variant="outline" onClick={() => setOpen(true)}><CalendarCheck />Mark the whole day</Button>{open && <Sheet onClose={() => setOpen(false)} onDone={() => { setOpen(false); reload(); }} />}</>; }
function Sheet({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [day, setDay] = useState(todayIso()); const { data: emps, error } = useFetch<any[]>('/lookups/employees'); const { data: cur } = useFetch('/attendance', { from: day, to: day, limit: 200 }); const [v, setV] = useState<Record<string, string>>({}); const [busy, setBusy] = useState(false);
  useEffect(() => { if (emps && cur) setV(Object.fromEntries(emps.map((e) => [e.value, cur.rows.find((r: any) => r.employee?._id === e.value)?.status ?? 'present']))); }, [emps, cur]);
  const save = async () => { setBusy(true); try { await api.post('/attendance/bulk', { date: day, rows: Object.entries(v).map(([employee, status]) => ({ employee, status })) }); toast.success('Attendance saved'); onDone(); } catch (e) { toast.error(errorText(e)); setBusy(false); } };
  return <Modal open wide onClose={onClose} title="Mark attendance" footer={<><Button variant="outline" onClick={onClose}>Back</Button><Button loading={busy} disabled={!emps?.length} onClick={() => void save()}>Save attendance</Button></>}>{error ? <ErrorBox message={error} /> : !emps ? <Loading /> : <><div className="mb-3 flex items-center gap-2"><Input type="date" aria-label="Date" className="w-40" value={day} max={todayIso()} onChange={(e) => setDay(e.target.value)} /><span className="text-muted">{bs(day)} BS</span></div><ul className="divide-y rounded-md border">{emps.map((e) => <li key={e.value} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"><span className="font-medium">{e.label}</span><div role="radiogroup" aria-label={e.label} className="flex flex-wrap gap-1">{ST.map((s) => <button key={s} type="button" role="radio" aria-checked={v[e.value] === s} onClick={() => setV({ ...v, [e.value]: s })} className={cn('rounded border px-2 py-1 text-xs', v[e.value] === s ? 'border-primary bg-primary text-white' : 'border-slate-300 hover:bg-slate-50')}>{title(s)}</button>)}</div></li>)}</ul></>}</Modal>;
}
