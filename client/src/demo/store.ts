/**
 * Demo database. Records are read from src/demo/data/*.json.
 * Whatever the user adds or changes is kept in this browser (localStorage) and can be reset from the profile menu.
 */
const files = import.meta.glob('./data/*.json', { eager: true, import: 'default' }) as Record<string, any>;
const seed = (n: string) => files[`./data/${n}.json`];
const KEY = 'himalaya-demo-v1';
type Overlay = { rows: Record<string, Record<string, any>>; gone: Record<string, string[]>; settings?: any; seq: Record<string, number> };
const empty = (): Overlay => ({ rows: {}, gone: {}, seq: {} });
let ov: Overlay = empty();
try { ov = { ...empty(), ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { /* private mode: keep changes in memory */ }
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(ov)); } catch { /* storage full or blocked */ } };

const cache = new Map<string, any[]>();
export function table(name: string): any[] {
  let t = cache.get(name);
  if (!t) {
    const o = ov.rows[name] ?? {}; const gone = new Set(ov.gone[name] ?? []); const base = structuredClone(seed(name) ?? []) as any[]; const ids = new Set(base.map((r) => r._id));
    t = [...Object.values(o).filter((r) => !ids.has(r._id)).reverse(), ...base.filter((r) => !gone.has(r._id)).map((r) => o[r._id] ?? r)];
    cache.set(name, t);
  }
  return t;
}
export const find = (name: string, id: any) => table(name).find((r) => r._id === (id?._id ?? id));
export function put(name: string, r: any) {
  const t = table(name); const i = t.findIndex((x) => x._id === r._id); if (i < 0) t.unshift(r); else t[i] = r;
  r.updatedAt = new Date().toISOString(); (ov.rows[name] ??= {})[r._id] = r; persist(); return r;
}
export function drop(name: string, id: string) { cache.set(name, table(name).filter((r) => r._id !== id)); delete ov.rows[name]?.[id]; (ov.gone[name] ??= []).push(id); persist(); }
export const single = (name: string) => seed(name);
export function settings() { return { ...structuredClone(seed('settings')), ...(ov.settings ?? {}) }; }
export function saveSettings(k: string, v: any) { ov.settings = { ...(ov.settings ?? {}), [k]: v }; persist(); }
export function nextNo(prefix: string, width = 4) {
  const start = Object.values(files).flat().reduce((m: number, r: any) => { const x = new RegExp(`^${prefix}-(?:\\d{4}-)?(\\d+)$`).exec(r?.no ?? r?.batchNo ?? (prefix === 'CUS' ? r?.code : '') ?? ''); return x ? Math.max(m, Number(x[1])) : m; }, 0) as number;
  const n = Math.max(start, ov.seq[prefix] ?? 0) + 1; ov.seq[prefix] = n; persist(); return `${prefix}${prefix === 'CUS' ? '' : '-8384'}-${String(n).padStart(width, '0')}`;
}
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
export function resetDemo() { ov = empty(); cache.clear(); try { localStorage.removeItem(KEY); } catch { /* nothing stored */ } }
