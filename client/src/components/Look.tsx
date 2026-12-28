import { FileText, LayoutGrid, Table2, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/lib/utils';
import { NAV } from '@/modules/nav';

/** Colours for cards: icon tile, card tint and border, and the light that runs round the border on hover. */
export const HUE = {
  blue: ['bg-blue-600 text-white', 'border-blue-200 bg-blue-50/70 hover:border-blue-400', '#1d4ed8'], mustard: ['bg-mustard text-navy', 'border-amber-300/80 bg-amber-50/80 hover:border-amber-400', '#d99a06'], green: ['bg-emerald-600 text-white', 'border-emerald-200 bg-emerald-50/70 hover:border-emerald-400', '#059669'],
  rose: ['bg-rose-600 text-white', 'border-rose-200 bg-rose-50/70 hover:border-rose-400', '#e11d48'], violet: ['bg-violet-600 text-white', 'border-violet-200 bg-violet-50/70 hover:border-violet-400', '#7c3aed'], cake: ['bg-cake text-white', 'border-orange-200 bg-orange-50/70 hover:border-orange-300', '#8a5a2b'],
} as const;
export type Hue = keyof typeof HUE;
const GROUP: Record<string, Hue> = { Purchase: 'green', Inventory: 'cake', Manufacturing: 'mustard', Sales: 'blue', Finance: 'violet', People: 'rose', Marketing: 'violet' };
/** Every module keeps one icon (the one in the menu) and one colour, wherever its records appear. */
export function lookOf(path = ''): { icon: LucideIcon; hue: Hue; label?: string } {
  for (const g of NAV) for (const i of g.items) if (i.to !== '/' && (path === i.to || path.startsWith(`${i.to}/`))) return { icon: i.icon, hue: GROUP[g.group] ?? 'blue', label: i.label };
  return { icon: FileText, hue: 'blue' };
}
export const Tile = ({ icon: I, hue, className }: { icon: LucideIcon; hue: Hue; className?: string }) => <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg [&_svg]:size-[18px]', HUE[hue][0], className)}><I strokeWidth={1.9} aria-hidden="true" /></span>;

export type View = 'table' | 'cards';
/** Remembers table or cards for each page. Phones start with cards, because wide tables do not fit. */
export function useView(page: string, start?: View) {
  const key = `himalaya-view:${page}`; const [v, setV] = useState<View>(() => { try { const s = localStorage.getItem(key); if (s === 'table' || s === 'cards') return s; } catch { /* private mode */ } return start ?? (window.matchMedia('(max-width: 639px)').matches ? 'cards' : 'table'); });
  return [v, (x: View) => { setV(x); try { localStorage.setItem(key, x); } catch { /* private mode */ } }] as const;
}
export const ViewToggle = ({ value, onChange, className }: { value: View; onChange: (v: View) => void; className?: string }) => <div role="group" aria-label="Show records as" className={cn('flex h-9 shrink-0 rounded-lg border border-slate-300 bg-slate-100 p-0.5', className)}>{([['table', 'Table', Table2], ['cards', 'Cards', LayoutGrid]] as const).map(([k, l, I]) => <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)} className={cn('flex items-center gap-1.5 rounded-md px-2.5 text-xs font-medium', value === k ? 'bg-white text-ink shadow-sm' : 'text-muted hover:text-ink')}><I className="size-3.5" aria-hidden="true" />{l}</button>)}</div>;
