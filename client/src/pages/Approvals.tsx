import { Bell, Check, CheckCheck, CircleCheck, ClipboardCheck, Info, OctagonAlert, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { ActionDialog } from '@/components/Actions';
import { Avatar } from '@/components/Brand';
import { DataTable, type Col } from '@/components/DataTable';
import { lookOf, Tile, useView, ViewToggle, type Hue } from '@/components/Look';
import { Badge, Button, Empty, PageHeader, Pills } from '@/components/ui';
import { api } from '@/lib/api';
import { cn, dateTime, money, title, useFetch } from '@/lib/utils';
import { useAuth } from '@/store/auth';

const day = (d: string) => dateTime(d).split(', ')[0]; const time = (d: string) => dateTime(d).split(', ')[1];
const kindOf = (t: string) => title(t.replace(/([a-z])([A-Z])/g, '$1 $2').replace('Grn', 'Goods receipt').toLowerCase());
const Who = ({ name }: { name?: string }) => (name ? <span className="flex items-center gap-2"><Avatar name={name} className="size-6 text-[10px]" /><span className="truncate">{name}</span></span> : <span className="text-slate-400">-</span>);
const Fact = ({ label, children }: { label: string; children: ReactNode }) => <div className="min-w-0"><dt className="text-[11px] text-muted">{label}</dt><dd className="truncate text-[12.5px] font-medium">{children}</dd></div>;
const Npr = ({ n }: { n?: number }) => (n ? <span className="num font-semibold">{money(n)}</span> : <span className="text-slate-400">-</span>);
const box = 'overflow-hidden rounded-xl border bg-white';

export function Approvals() {
  const me = useAuth((s) => s.user)!; const [tab, setTab] = useState<'pending' | 'mine' | 'all'>('pending'); const [page, setPage] = useState(1); const [view, setView] = useView('/approvals'); const { data, loading, error, reload } = useFetch('/approvals', { status: tab === 'pending' ? 'pending' : 'all', mine: tab === 'mine', page }); const [act, setAct] = useState<{ a: any; ok: boolean } | null>(null);
  const waits = (a: any) => a.status === 'pending' && !a.canDecide; const why = (a: any) => (a.requestedByName === me.name ? 'Your request' : 'Someone else decides');
  const buttons = (a: any, wide = false) => (a.canDecide ? <div className={cn('flex gap-1.5', wide && 'w-full [&>button]:flex-1')}><Button size={wide ? 'md' : 'sm'} variant="outline" className={wide ? 'h-8' : ''} aria-label={`Reject ${a.refNo}`} onClick={() => setAct({ a, ok: false })}><X />Reject</Button><Button size={wide ? 'md' : 'sm'} className={wide ? 'h-8' : ''} aria-label={`Approve ${a.refNo}`} onClick={() => setAct({ a, ok: true })}><Check />Approve</Button></div> : waits(a) ? <span className="text-xs text-muted">{why(a)}</span> : null);
  const cols: Col[] = [
    { key: 'refNo', label: 'Number', render: (a) => <Link to={a.link} className="font-semibold text-primary hover:underline">{a.refNo}</Link> },
    { key: 'docType', label: 'Type', render: (a) => <span className="flex items-center gap-2"><Tile {...lookOf(a.link)} className="size-6 rounded-md [&_svg]:size-3.5" />{kindOf(a.docType)}</span> },
    { key: 'title', label: 'Details', wrap: true, render: (a) => <><span>{a.title}</span>{a.reason && <span className="block text-xs text-amber-800">{a.reason}</span>}</> },
    { key: 'requestedByName', label: 'Requested by', render: (a) => <Who name={a.requestedByName} /> },
    { key: 'day', label: 'Date', render: (a) => day(a.createdAt) }, { key: 'time', label: 'Time', render: (a) => <span className="num">{time(a.createdAt)}</span> },
    { key: 'amount', label: 'Amount (NPR)', type: 'money', render: (a) => <Npr n={a.amount} /> },
    ...(tab === 'pending' ? [] : [{ key: 'status', label: 'Status', type: 'status' }, { key: 'decidedByName', label: 'Decided by', render: (a: any) => <Who name={a.decidedByName} /> }, { key: 'remarks', label: 'Remarks' }] as Col[]),
  ];
  const card = (a: any) => <article className="flex h-full flex-col rounded-xl border border-slate-200 bg-white transition-[border-color,box-shadow] hover:border-primary/50 hover:shadow-md">
    <div className="flex items-start gap-2.5 p-3 pb-2"><Tile {...lookOf(a.link)} /><div className="min-w-0 flex-1"><Link to={a.link} className="font-semibold leading-tight text-primary hover:underline">{a.refNo}</Link><p className="text-xs text-muted">{kindOf(a.docType)}</p></div>{a.amount > 0 ? <p className="text-right leading-tight"><span className="display num text-lg font-semibold">{money(a.amount)}</span><span className="block text-[11px] text-muted">NPR</span></p> : null}</div>
    <div className="flex-1 px-3 pb-2.5"><p className="font-medium">{a.title}</p>{a.reason && <p className="mt-1.5 rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-900">{a.reason}</p>}<dl className="mt-2 grid grid-cols-[1.3fr_1fr] gap-x-3 gap-y-1.5"><Fact label="Requested by"><Who name={a.requestedByName} /></Fact><Fact label="Date and time">{day(a.createdAt)}<span className="num block text-xs font-normal text-muted">{time(a.createdAt)}</span></Fact>{a.decidedByName && <Fact label="Decided by"><Who name={a.decidedByName} /></Fact>}{a.remarks && <Fact label="Remarks">{a.remarks}</Fact>}</dl></div>
    <div className="flex min-h-12 items-center justify-between rounded-b-xl border-t bg-slate-50/70 px-3 py-2">{a.canDecide ? buttons(a, true) : <><Badge value={a.status} />{buttons(a)}</>}</div></article>;
  return <><PageHeader title="Approvals" icon={<Tile icon={ClipboardCheck} hue="blue" />} sub={data?.total > 0 ? <><span className="font-semibold text-ink">{data.total}</span> {data.total === 1 ? 'request' : 'requests'}{data.sum > 0 && <>, NPR <span className="num font-semibold text-ink">{money(data.sum)}</span></>}</> : 'You cannot approve your own requests'} middle={<Pills label="Show requests" value={tab} onChange={(t) => { setTab(t as typeof tab); setPage(1); }} items={[{ value: 'pending', label: 'Waiting' }, { value: 'mine', label: 'My requests' }, { value: 'all', label: 'All decisions' }]} />}><ViewToggle value={view} onChange={setView} /></PageHeader>
    <div className={box}><DataTable columns={cols} rows={data?.rows ?? []} total={data?.total} page={page} limit={data?.limit} onPage={data?.total > data?.limit ? setPage : undefined} loading={loading} error={error} retry={reload} card={view === 'cards' ? card : undefined} actions={tab === 'pending' ? (a) => buttons(a) : undefined} empty={<Empty title={tab === 'pending' ? 'Nothing is waiting for approval' : 'No requests yet'} />} /></div>
    {act && <ActionDialog key={act.a._id + act.ok} onClose={() => setAct(null)} action={{ label: act.ok ? 'Approve' : 'Reject', confirm: `${act.a.refNo}: ${act.a.title}`, variant: act.ok ? 'primary' : 'dangerOutline', fields: [{ name: 'remarks', label: act.ok ? 'Remarks (optional)' : 'Reason', type: 'textarea', required: !act.ok, wide: true }] }} onRun={async (b) => { await api.post(`/approvals/${act.a._id}/${act.ok ? 'approve' : 'reject'}`, b); toast.success(`${act.a.refNo} ${act.ok ? 'approved' : 'rejected'}`); void reload(); }} />}</>;
}

const LEVEL: Record<string, { icon: LucideIcon; hue: Hue; label: string; badge: string }> = { critical: { icon: OctagonAlert, hue: 'rose', label: 'Urgent', badge: 'critical' }, warning: { icon: TriangleAlert, hue: 'mustard', label: 'Needs attention', badge: 'warning' }, success: { icon: CircleCheck, hue: 'green', label: 'Done', badge: 'success' }, info: { icon: Info, hue: 'blue', label: 'For information', badge: 'info' } };
const levelOf = (n: any) => LEVEL[n.severity] ?? LEVEL.info;
/** Splits a message such as "Approval needed: PV-0015" and "Payment to Dang · NPR 9,000.00" into its own columns. */
function split(n: any) {
  const [, subject, about] = /^(.+?): (.+)$/.exec(n.title) ?? /^(High wastage) in (.+)$/.exec(n.title) ?? []; const said = /^(\S+-\d+-\d+) (approved|rejected)$/.exec(n.title); const amt = /^(.*?) · NPR ([\d,.]+)$/.exec(n.message ?? '');
  return { subject: said ? title(said[2]) : subject ?? n.title, about: said ? said[1] : about, details: amt ? amt[1] : n.message, amount: amt?.[2] };
}
export function NotificationsPage() {
  const [page, setPage] = useState(1); const [tab, setTab] = useState<'all' | 'unread'>('all'); const [view, setView] = useView('/notifications'); const { data, loading, error, reload } = useFetch('/notifications', { page, ...(tab === 'unread' ? { unread: true } : {}) }); const nav = useNavigate();
  const read = async (ids?: string[]) => { await api.post('/notifications/read', { ids }).catch(() => undefined); void reload(); }; const open = (n: any) => { if (!n.read) void read([n._id]); if (n.link) nav(n.link); };
  const rows = (data?.rows ?? []).map((n: any) => ({ ...n, ...split(n) }));
  const mark = (n: any) => (n.read ? null : <Button variant="ghost" size="iconSm" aria-label={`Mark as read: ${n.title}`} title="Mark as read" onClick={() => void read([n._id])}><Check /></Button>);
  const Subject = ({ n }: { n: any }) => <button type="button" onClick={(e) => { e.stopPropagation(); open(n); }} className={cn('text-left hover:text-primary hover:underline', n.read ? 'font-medium' : 'font-semibold')}>{n.subject}{!n.read && <span className="sr-only"> (unread)</span>}</button>;
  const cols: Col[] = [
    { key: 'subject', label: 'Notification', render: (n) => <span className="flex items-center gap-2"><span className={cn('size-2 shrink-0 rounded-full', n.read ? 'bg-transparent' : 'bg-primary')} /><Tile {...levelOf(n)} className="size-6 rounded-md [&_svg]:size-3.5" /><Subject n={n} /></span> },
    { key: 'about', label: 'Record', render: (n) => (n.about ? <span className="font-medium">{n.about}</span> : <span className="text-slate-400">-</span>) }, { key: 'details', label: 'Details', wrap: true },
    { key: 'amount', label: 'Amount (NPR)', type: 'money', render: (n) => (n.amount ? <span className="num font-semibold">{n.amount}</span> : <span className="text-slate-400">-</span>) }, { key: 'severity', label: 'Priority', render: (n) => <Badge value={levelOf(n).badge} label={levelOf(n).label} /> },
    { key: 'day', label: 'Date', render: (n) => day(n.createdAt) }, { key: 'time', label: 'Time', render: (n) => <span className="num">{time(n.createdAt)}</span> },
  ];
  const card = (n: any) => <article onClick={() => open(n)} className={cn('flex h-full cursor-pointer flex-col rounded-xl border bg-white p-3 transition-[border-color,box-shadow] hover:border-primary/50 hover:shadow-md', n.read ? 'border-slate-200' : 'border-blue-300 shadow-[inset_3px_0_0_var(--color-primary)]')}><div className="flex items-start gap-2.5"><Tile {...levelOf(n)} /><div className="min-w-0 flex-1"><p className="leading-tight"><Subject n={n} /></p><p className="mt-0.5 truncate text-xs text-muted">{n.about}</p></div><div className="-mr-1 -mt-1" onClick={(e) => e.stopPropagation()}>{mark(n)}</div></div><p className="mt-2 flex-1">{n.details}</p>{n.amount && <p className="display num mt-1.5 text-lg font-semibold leading-none">{n.amount}<span className="ml-1 font-sans text-[11px] font-normal text-muted">NPR</span></p>}<div className="mt-2.5 flex items-center justify-between gap-2 border-t pt-2"><Badge value={levelOf(n).badge} label={levelOf(n).label} /><span className="num text-xs text-muted">{day(n.createdAt)}, {time(n.createdAt)}</span></div></article>;
  return <><PageHeader title="Notifications" icon={<Tile icon={Bell} hue="mustard" />} sub={data ? (data.unread ? `${data.unread} unread` : 'All read') : undefined} middle={<Pills label="Show notifications" value={tab} onChange={(t) => { setTab(t as typeof tab); setPage(1); }} items={[{ value: 'all', label: 'All' }, { value: 'unread', label: data?.unread ? `Unread (${data.unread})` : 'Unread' }]} />}>{data?.unread > 0 && <Button variant="outline" onClick={() => void read()}><CheckCheck />Mark all as read</Button>}<ViewToggle value={view} onChange={setView} /></PageHeader>
    <div className={box}><DataTable columns={cols} rows={rows} total={data?.total} page={page} limit={data?.limit} onPage={data?.total > data?.limit ? setPage : undefined} loading={loading} error={error} retry={reload} onRow={open} card={view === 'cards' ? card : undefined} actions={mark} empty={<Empty title={tab === 'unread' ? 'You have read everything' : 'No notifications yet'} />} /></div></>;
}
