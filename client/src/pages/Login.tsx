import { ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Navigate } from 'react-router';
import { Avatar, Mark } from '@/components/Brand';
import { HimalayaScene } from '@/components/HimalayaScene';
import { Empty, Loading, PageHeader } from '@/components/ui';
import { title } from '@/lib/utils';
import { useAuth } from '@/store/auth';

const DOES: Record<string, string> = { owner: 'Everything, plus approvals and settings', factory_manager: 'Seed purchase, production, quality and packing', accountant: 'Invoices, payments, expenses and reports', sales_executive: 'Customers, orders and dispatch', digital_marketing: 'Campaigns, leads and content' };
/* BACKEND: replace the role list with an email and password form that calls
     const r = await api.post('/auth/login', { email, password }); signIn(r.data.accessToken, r.data.user);  */
export function Login() {
  const { user, signIn } = useAuth(); const [users, setUsers] = useState<any[] | null>(null); useEffect(() => { void import('@/demo/session').then((m) => setUsers(m.demoUsers())); }, []); if (user) return <Navigate to="/" replace />;
  const go = async (id: string) => { const { demoUser } = await import('@/demo/session'); const u = demoUser(id); if (u) signIn('demo', u); };
  return <main className="grid min-h-dvh bg-white lg:grid-cols-[1.15fr_1fr]"><section className="relative flex min-h-56 flex-col overflow-hidden bg-navy p-6 text-white sm:p-12"><HimalayaScene className="absolute inset-0" /><div className="relative flex items-center gap-3"><Mark className="size-11" /><p className="display text-lg font-semibold">Himalaya Pure Oil</p></div><div className="relative mt-auto mb-auto hidden max-w-lg pb-48 lg:block"><p className="display text-5xl font-semibold leading-[1.15]" lang="ne">हिमालय शुद्ध तेल</p><p className="display mt-4 text-2xl leading-snug text-blue-100">From mustard seed to sealed bottle, every kilogram accounted for.</p></div></section>
    <section className="flex items-center justify-center p-5 sm:p-10"><div className="w-full max-w-md"><h1 className="text-3xl font-semibold">Choose who you are</h1><p className="mb-6 mt-1 text-sm text-muted">This is a demo with sample data, so no password is needed. Each role sees its own menu.</p>{!users ? <Loading /> : <ul className="space-y-2.5">{users.map((u) => <li key={u._id}><button type="button" onClick={() => void go(u._id)} className="group flex w-full items-center gap-3.5 rounded-xl border p-3 text-left hover:border-mustard hover:bg-mustard-soft"><Avatar name={u.name} className="size-11 rounded-xl text-sm" /><span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{u.role.name}</span><span className="block text-muted">{DOES[u.role.key] ?? title(u.role.name)}</span></span><ChevronRight className="size-4 text-slate-400 group-hover:text-ink" /></button></li>)}</ul>}<p className="mt-6 text-xs text-muted">Himalaya Food Industry Pvt. Ltd., Janakpur, Dhanusha, Nepal</p></div></section></main>;
}
export function ChangePassword() { return <div className="mx-auto max-w-lg"><PageHeader title="Change password" /><div className="rounded-xl border bg-white"><Empty title="Passwords are off in the demo">They return when the backend is connected.</Empty></div></div>; }
