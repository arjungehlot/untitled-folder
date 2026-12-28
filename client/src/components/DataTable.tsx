import { flexRender, getCoreRowModel, useReactTable, type ColumnDef } from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button, Empty, ErrorBox, Loading } from '@/components/ui';
import { cn } from '@/lib/utils';
import { Cell, isNumeric, type CellType } from './Cell';

export interface Col { key: string; label: string; type?: CellType; sort?: boolean; render?: (row: any) => ReactNode; wrap?: boolean }
interface Props { columns: Col[]; rows: any[]; total?: number; page?: number; limit?: number; sort?: string; onSort?: (s: string) => void; onPage?: (p: number) => void; onRow?: (row: any) => void; actions?: (row: any) => ReactNode; loading?: boolean; error?: string; retry?: () => void; empty?: ReactNode; maxHeight?: string; /** When set, each record is drawn as a card instead of a table row. */ card?: (row: any) => ReactNode }
export function DataTable({ columns, rows, total, page = 1, limit = 20, sort = '', onSort, onPage, onRow, actions, loading, error, retry, empty, maxHeight = 'max-h-[calc(100dvh-15rem)]', card }: Props) {
  const defs: ColumnDef<any>[] = columns.map((c) => ({ id: c.key, header: c.label, enableSorting: !!onSort && c.sort !== false && !c.key.includes('.'), meta: c, cell: ({ row }) => c.render ? c.render(row.original) : <Cell row={row.original} name={c.key} type={c.type} /> }));
  if (actions) defs.push({ id: '_a', header: '', enableSorting: false, cell: ({ row }) => <div className="flex justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>{actions(row.original)}</div> });
  const t = useReactTable({ data: rows, columns: defs, getCoreRowModel: getCoreRowModel(), manualPagination: true, manualSorting: true, getRowId: (r, i) => r._id ?? String(i) });
  const pages = Math.max(1, Math.ceil((total ?? rows.length) / limit));
  if (error) return <div className="p-3"><ErrorBox message={error} retry={retry} /></div>;
  if (loading && !rows.length) return <Loading />;
  return <div className={cn(loading && 'opacity-60')}>
    {card ? <div className="bg-surface/70">{rows.length ? <ul className="grid gap-2.5 p-2.5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">{rows.map((r, i) => <li key={r._id ?? i} className="min-w-0">{card(r)}</li>)}</ul> : empty ?? <Empty title="No records found" />}</div> : <div className={cn('relative overflow-auto', maxHeight)}><table className="w-full border-separate border-spacing-0">
      <thead>{t.getHeaderGroups().map((g) => <tr key={g.id}>{g.headers.map((h) => { const c = h.column.columnDef.meta as Col | undefined; const on = sort.replace('-', '') === c?.key; const S = on ? (sort.startsWith('-') ? ArrowDown : ArrowUp) : ChevronsUpDown;
        return <th key={h.id} scope="col" aria-sort={on ? (sort.startsWith('-') ? 'descending' : 'ascending') : undefined} className={cn('sticky top-0 z-10 whitespace-nowrap border-b bg-surface px-2.5 py-2 text-left text-xs font-semibold text-slate-600', isNumeric(c?.type) && 'text-right', !c && 'right-0 z-20')}>{h.column.getCanSort() ? <button type="button" className="inline-flex items-center gap-1 hover:text-ink" onClick={() => onSort!(on && !sort.startsWith('-') ? `-${c!.key}` : c!.key)}>{c!.label}<S className={cn('size-3', on ? 'text-primary' : 'text-slate-400')} /></button> : c ? c.label : <span className="sr-only">Actions</span>}</th>; })}</tr>)}</thead>
      <tbody>{t.getRowModel().rows.map((r) => <tr key={r.id} onClick={onRow ? () => onRow(r.original) : undefined} className={cn('group', onRow && 'cursor-pointer hover:bg-primary-soft/60')}>{r.getVisibleCells().map((c) => { const m = c.column.columnDef.meta as Col | undefined; return <td key={c.id} className={cn('border-b border-slate-100 px-2.5 py-1.5 align-middle', !m && cn('sticky right-0 z-[5] bg-white pl-2', onRow && 'group-hover:bg-primary-soft'), isNumeric(m?.type) && 'text-right', m?.wrap ? 'min-w-52' : 'max-w-72 truncate whitespace-nowrap')}>{flexRender(c.column.columnDef.cell, c.getContext())}</td>; })}</tr>)}</tbody>
    </table>{!rows.length && (empty ?? <Empty title="No records found" />)}</div>}
    {onPage && !!rows.length && <div className="flex items-center justify-between gap-2 border-t px-3 py-2 text-muted"><span>{(page - 1) * limit + 1}-{Math.min(page * limit, total ?? 0)} of {(total ?? 0).toLocaleString('en-IN')}</span><div className="flex items-center gap-1"><Button variant="outline" size="iconSm" aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft /></Button><span className="px-2">Page {page} of {pages}</span><Button variant="outline" size="iconSm" aria-label="Next page" disabled={page >= pages} onClick={() => onPage(page + 1)}><ChevronRight /></Button></div></div>}
  </div>;
}
