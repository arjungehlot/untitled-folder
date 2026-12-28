import { Component, lazy, Suspense, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useNavigate, useParams, type Location } from 'react-router';
import { Toaster } from 'sonner';
import { FormHost } from '@/components/FormShell';
import { Layout } from '@/components/Layout';
import { Button, Empty, ErrorBox, Loading } from '@/components/ui';
import { refreshSession } from '@/lib/api';
import { recordsChanged } from '@/lib/utils';
import { RESOURCES } from '@/modules/config';
import { NAV } from '@/modules/nav';
import type { Resource } from '@/modules/types';
import { can, useAuth } from '@/store/auth';

// Each page is its own file, downloaded when it is first opened.
const Dashboard = lazy(() => import('@/pages/Dashboard'));
const Login = lazy(() => import('@/pages/Login').then((m) => ({ default: m.Login })));
const ChangePassword = lazy(() => import('@/pages/Login').then((m) => ({ default: m.ChangePassword })));
const Approvals = lazy(() => import('@/pages/Approvals').then((m) => ({ default: m.Approvals })));
const NotificationsPage = lazy(() => import('@/pages/Approvals').then((m) => ({ default: m.NotificationsPage })));
const Reports = lazy(() => import('@/pages/Reports').then((m) => ({ default: m.Reports })));
const ReportView = lazy(() => import('@/pages/Reports').then((m) => ({ default: m.ReportView })));
const ResourceList = lazy(() => import('@/pages/ResourceList').then((m) => ({ default: m.ResourceList })));
const ResourceDetail = lazy(() => import('@/pages/ResourceDetail').then((m) => ({ default: m.ResourceDetail })));
const RecordForm = lazy(() => import('@/components/RecordForm').then((m) => ({ default: m.RecordForm })));
const CostingPage = lazy(() => import('@/pages/CostingPage').then((m) => ({ default: m.CostingPage })));
const SettingsPage = lazy(() => import('@/pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const UsersPage = lazy(() => import('@/pages/UsersPage').then((m) => ({ default: m.UsersPage })));
class Boundary extends Component<{ children: ReactNode }, { bad: boolean }> { state = { bad: false }; static getDerivedStateFromError() { return { bad: true }; } render() { return this.state.bad ? <ErrorBox message="This page ran into a problem. Your saved data is safe." retry={() => window.location.reload()} /> : this.props.children; } }
const Page = ({ perm, children }: { perm?: string; children: ReactNode }) => { const { pathname } = useLocation(); return can(perm) ? <Boundary key={pathname}><Suspense fallback={<Loading />}>{children}</Suspense></Boundary> : <Empty title="You do not have access to this page">Ask the owner if you need it.</Empty>; };
const Detail = ({ res }: { res: Resource }) => { const { id } = useParams(); return <ResourceDetail key={id} res={res} id={id!} />; };
const Home = () => { if (can('dashboard:view')) return <Page><Dashboard /></Page>; const first = NAV.flatMap((g) => g.items).find((i) => i.to !== '/' && can(i.perm)); return <Navigate to={first?.to ?? '/notifications'} replace />; };
function Guard() { const u = useAuth((s) => s.user); if (!u) return <Navigate to="/login" replace />; if (u.mustChangePassword) return <main className="min-h-dvh bg-surface p-4 pt-16"><ChangePassword /></main>; return <Layout />; }
/** Finds the form an address stands for, such as /sales/orders/new or /sales/orders/123/edit. */
function formAt(path: string) { for (const r of RESOURCES) { if (r.readOnly || !path.startsWith(`${r.path}/`)) continue; const [a, b, c] = path.slice(r.path.length + 1).split('/'); if (a === 'new' && !b) return { res: r }; if (a && b === 'edit' && !c && !r.noEdit) return { res: r, id: a }; } return undefined; }
/** Forms have their own address but open over the page the person came from, which stays as it was. */
function Views() {
  const loc = useLocation(); const nav = useNavigate(); const user = useAuth((s) => s.user); const from = useRef<Location | null>(null); const at = formAt(loc.pathname); if (!at) from.current = loc;
  const res = at?.res; const id = at?.id; const home = res ? (id && !res.noDetail ? `${res.path}/${id}` : res.path) : '/'; const behind = at ? from.current ?? { ...loc, pathname: home, search: '', key: 'behind' } : loc;
  const host = useMemo(() => { const close = () => { if (from.current) void nav(-1); else void nav(home, { replace: true }); }; return { close, done: (made?: string) => { if (id || !res || res.noDetail || !made) close(); else void nav(`${res.path}/${made}`, { replace: true }); recordsChanged(); } }; }, [nav, home, id, res]);
  return <><Routes location={behind}><Route path="/login" element={<Login />} /><Route element={<Guard />}><Route index element={<Home />} /><Route path="change-password" element={<Page><ChangePassword /></Page>} /><Route path="approvals" element={<Page><Approvals /></Page>} /><Route path="notifications" element={<Page><NotificationsPage /></Page>} /><Route path="reports" element={<Page perm="reports:view"><Reports /></Page>} /><Route path="reports/:key" element={<Page perm="reports:view"><ReportView /></Page>} /><Route path="production/costing" element={<Page perm="costing:view"><CostingPage /></Page>} /><Route path="admin/settings" element={<Page perm="settings:view"><SettingsPage /></Page>} /><Route path="admin/users" element={<Page perm="users:view"><UsersPage /></Page>} />
    {RESOURCES.map((r) => <Route key={r.path} path={r.path}><Route index element={<Page perm={`${r.module}:view`}><ResourceList key={r.path} res={r} /></Page>} />{!r.noDetail && <Route path=":id" element={<Page perm={`${r.module}:view`}><Detail res={r} /></Page>} />}</Route>)}
    <Route path="*" element={<Empty title="Page not found"><Button asChild className="mt-2"><Link to="/">Go to the dashboard</Link></Button></Empty>} /></Route></Routes>
    {res && user && !user.mustChangePassword && can(`${res.module}:${id ? 'edit' : 'create'}`) && <FormHost value={host}><Suspense fallback={null}>{res.form && !id ? <res.form key={loc.key} /> : <RecordForm key={loc.pathname + loc.search} res={res} id={id} />}</Suspense></FormHost>}</>;
}
let started = false;
export default function App() {
  const { ready, setReady } = useAuth(); useEffect(() => { if (started) return; started = true; void refreshSession().finally(setReady); }, [setReady]); if (!ready) return <div className="flex h-dvh items-center justify-center"><Loading label="Opening" /></div>;
  return <BrowserRouter><Toaster position="top-right" richColors closeButton /><Boundary><Suspense fallback={<div className="flex h-dvh items-center justify-center"><Loading label="Opening" /></div>}><Views /></Suspense></Boundary></BrowserRouter>;
}
