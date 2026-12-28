import { Component, lazy, Suspense, useEffect, type ReactNode } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useParams } from 'react-router';
import { Toaster } from 'sonner';
import { Layout } from '@/components/Layout';
import { Button, Empty, ErrorBox, Loading } from '@/components/ui';
import { refreshSession } from '@/lib/api';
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
const Edit = ({ res }: { res: Resource }) => { const { id } = useParams(); return <RecordForm key={id} res={res} id={id} />; };
const Home = () => { if (can('dashboard:view')) return <Page><Dashboard /></Page>; const first = NAV.flatMap((g) => g.items).find((i) => i.to !== '/' && can(i.perm)); return <Navigate to={first?.to ?? '/notifications'} replace />; };
function Guard() { const u = useAuth((s) => s.user); if (!u) return <Navigate to="/login" replace />; if (u.mustChangePassword) return <main className="min-h-dvh bg-surface p-4 pt-16"><ChangePassword /></main>; return <Layout />; }
let started = false;
export default function App() {
  const { ready, setReady } = useAuth(); useEffect(() => { if (started) return; started = true; void refreshSession().finally(setReady); }, [setReady]); if (!ready) return <div className="flex h-dvh items-center justify-center"><Loading label="Opening" /></div>;
  return <BrowserRouter><Toaster position="top-right" richColors closeButton /><Boundary><Suspense fallback={<div className="flex h-dvh items-center justify-center"><Loading label="Opening" /></div>}><Routes><Route path="/login" element={<Login />} /><Route element={<Guard />}><Route index element={<Home />} /><Route path="change-password" element={<Page><ChangePassword /></Page>} /><Route path="approvals" element={<Page><Approvals /></Page>} /><Route path="notifications" element={<Page><NotificationsPage /></Page>} /><Route path="reports" element={<Page perm="reports:view"><Reports /></Page>} /><Route path="reports/:key" element={<Page perm="reports:view"><ReportView /></Page>} /><Route path="production/costing" element={<Page perm="costing:view"><CostingPage /></Page>} /><Route path="admin/settings" element={<Page perm="settings:view"><SettingsPage /></Page>} /><Route path="admin/users" element={<Page perm="users:view"><UsersPage /></Page>} />
    {RESOURCES.map((r) => <Route key={r.path} path={r.path}><Route index element={<Page perm={`${r.module}:view`}><ResourceList key={r.path} res={r} /></Page>} />{!r.readOnly && <Route path="new" element={<Page perm={`${r.module}:create`}>{r.form ? <r.form /> : <RecordForm res={r} />}</Page>} />}{!r.noDetail && <Route path=":id" element={<Page perm={`${r.module}:view`}><Detail res={r} /></Page>} />}{!r.readOnly && !r.noEdit && <Route path=":id/edit" element={<Page perm={`${r.module}:edit`}><Edit res={r} /></Page>} />}</Route>)}
    <Route path="*" element={<Empty title="Page not found"><Button asChild className="mt-2"><Link to="/">Go to the dashboard</Link></Button></Empty>} /></Route></Routes></Suspense></Boundary></BrowserRouter>;
}
