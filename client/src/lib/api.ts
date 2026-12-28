import axios, { type AxiosAdapter, type AxiosError } from 'axios';
import { useAuth } from '@/store/auth';

/*
 * DEMO MODE: the frontend runs alone, on the JSON files in src/demo/data.
 * To connect the real backend (server/ folder):
 *   1. remove the `adapter` line below
 *   2. uncomment the BACKEND blocks in this file, in pages/Login.tsx and in vite.config.ts
 */
const demoAdapter: AxiosAdapter = async (c) => (await import('@/demo/server')).demoAdapter(c);
export const api = axios.create({ baseURL: '', adapter: demoAdapter });
// BACKEND: export const api = axios.create({ baseURL: '/api', withCredentials: true });
/* BACKEND: sign-in tokens and session refresh
api.interceptors.request.use((c) => { const t = useAuth.getState().token; if (t) c.headers.Authorization = `Bearer ${t}`; return c; });

let refreshing: Promise<boolean> | null = null;
// The access token lives only in memory. The refresh token is an httpOnly cookie that scripts cannot read.
export function refreshSession() {
  refreshing ??= axios.post('/api/auth/refresh', {}, { withCredentials: true }).then((r) => { useAuth.getState().signIn(r.data.accessToken, r.data.user); return true; }).catch(() => false).finally(() => { refreshing = null; });
  return refreshing;
}
api.interceptors.response.use((r) => r, async (e: AxiosError) => {
  const c = e.config as InternalAxiosRequestConfig & { _retry?: boolean };
  if (e.response?.status === 401 && c && !c._retry && !c.url?.startsWith('/auth/login')) { c._retry = true; if (await refreshSession()) return api(c); useAuth.getState().signOut(); }
  throw e;
});
*/

/** Demo: the chosen role is remembered until the browser tab is closed. */
export async function refreshSession() {
  const id = sessionStorage.getItem('himalaya-demo-user'); if (!id) return false;
  const { demoUser } = await import('@/demo/session'); const u = demoUser(id); if (u) useAuth.getState().signIn('demo', u); return !!u;
}
export function errorText(e: unknown) {
  const x = e as AxiosError<{ message?: string }>;
  if (x.response?.data?.message) return x.response.data.message;
  if (x.code === 'ERR_NETWORK' || (x.response && x.response.status >= 502)) return 'Cannot reach the server. Check your connection and try again.';
  return 'Something went wrong. Please try again.';
}
async function blobError(e: unknown) { const x = e as AxiosError<Blob>; if (x.response?.data instanceof Blob) { try { return JSON.parse(await x.response.data.text()).message as string; } catch { /* fall through */ } } return errorText(e); }
export async function download(url: string, params: Record<string, unknown>, fallback: string) {
  try {
    const r = await api.get(url, { params, responseType: 'blob' }); const name = /filename="?([^";]+)/.exec(String(r.headers['content-disposition'] ?? ''))?.[1] ?? fallback;
    const a = document.createElement('a'); a.href = URL.createObjectURL(r.data); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  } catch (e) { throw new Error(await blobError(e)); }
}
export async function fetchPdf(type: string, id: string) {
  try { const r = await api.get(`/documents/${type}/${id}`, { responseType: 'blob' }); return { url: URL.createObjectURL(r.data), name: /filename="?([^";]+)/.exec(String(r.headers['content-disposition'] ?? ''))?.[1] ?? 'document.pdf' }; } catch (e) { throw new Error(await blobError(e)); }
}
