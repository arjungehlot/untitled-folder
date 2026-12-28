import { clsx, type ClassValue } from 'clsx';
import NepaliDate from 'nepali-date-converter';
import { useCallback, useEffect, useRef, useState } from 'react';
import { twMerge } from 'tailwind-merge';
import { api, errorText } from './api';

export const cn = (...c: ClassValue[]) => twMerge(clsx(c));
export const get = (o: any, path: string): any => path.split('.').reduce((a, k) => a?.[k], o);
export const money = (n: unknown) => (typeof n === 'number' ? n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-');
export const compact = (n: number) => { const a = Math.abs(n); return a >= 1e7 ? `${(n / 1e7).toFixed(2)} Cr` : a >= 1e5 ? `${(n / 1e5).toFixed(2)} L` : Math.round(n).toLocaleString('en-IN'); };
export const qty = (n: unknown) => (typeof n === 'number' ? n.toLocaleString('en-IN', { maximumFractionDigits: 3 }) : '-');
export const title = (s: unknown) => String(s ?? '').replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase());
export const isoDay = (d: unknown) => (d ? String(d).slice(0, 10) : '');
export const adDate = (d: unknown) => (d ? new Date(`${isoDay(d)}T00:00:00Z`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '-');
export const dateTime = (d: unknown) => (d ? new Date(String(d)).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kathmandu' }) : '-');
export function bs(d: unknown) { if (!d) return ''; const [y, m, x] = isoDay(d).split('-').map(Number); try { return new NepaliDate(new Date(y, m - 1, x)).format('YYYY-MM-DD'); } catch { return ''; } }
/** Today's date in Nepal, whatever the time zone of the computer. */
export const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' }).format(new Date());

const CHANGED = 'records-changed';
export const recordsChanged = () => window.dispatchEvent(new Event(CHANGED));
export function useFetch<T = any>(url: string | null, params?: Record<string, unknown>) {
  const [data, setData] = useState<T | null>(null); const [error, setError] = useState(''); const [loading, setLoading] = useState(!!url); const key = JSON.stringify(params ?? {}); const seq = useRef(0);
  const reload = useCallback(async () => {
    if (!url) { setData(null); setLoading(false); return; } const n = ++seq.current; setLoading(true); setError('');
    try { const r = await api.get(url, { params: JSON.parse(key) }); if (n === seq.current) setData(r.data); } catch (e) { if (n === seq.current) { setError(errorText(e)); setData(null); } } finally { if (n === seq.current) setLoading(false); }
  }, [url, key]);
  useEffect(() => { void reload(); return () => { seq.current++; }; }, [reload]);
  // A form that opens over a page saves behind its back, so the page loads its figures again.
  useEffect(() => { const f = () => void reload(); window.addEventListener(CHANGED, f); return () => window.removeEventListener(CHANGED, f); }, [reload]);
  return { data, error, loading, reload };
}
