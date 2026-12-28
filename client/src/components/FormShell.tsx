import { X } from 'lucide-react';
import { Dialog } from 'radix-ui';
import { createContext, useContext, useRef, useState, type FormEventHandler, type ReactNode } from 'react';
import { lookOf, Tile } from '@/components/Look';
import { Button, ErrorBox } from '@/components/ui';
import { cn } from '@/lib/utils';
import type { Resource } from '@/modules/types';

/** How a form closes. `done` is called after saving, with the id of a new record. */
export const FormHost = createContext<{ close: () => void; done: (id?: string) => void }>({ close: () => undefined, done: () => undefined });
export const useFormHost = () => useContext(FormHost);
/** Short forms slide in from the right. Forms with item lines, or with many fields, open in the middle. */
export const formPlace = (res: Resource): 'side' | 'center' => (res.lines || res.form || (res.fields?.length ?? 0) > 14 ? 'center' : 'side');

export function FormShell({ place, path, title, sub, fail, dirty, busy, saveLabel = 'Save', summary, wide, onSubmit, children }: { place: 'side' | 'center'; path: string; title: string; sub?: string; fail?: string; dirty?: boolean; busy?: boolean; saveLabel?: string; summary?: ReactNode; /** More room, for a form with a side column. */ wide?: boolean; onSubmit?: FormEventHandler<HTMLFormElement>; children: ReactNode }) {
  const { close } = useFormHost(); const [ask, setAsk] = useState(false); const [typed, setTyped] = useState(false); const body = useRef<HTMLDivElement>(null); const leave = () => (dirty || typed ? setAsk(true) : close());
  return <Dialog.Root open onOpenChange={(o) => { if (!o) leave(); }}><Dialog.Portal><Dialog.Overlay className="shade fixed inset-0 z-50 bg-navy/45" />
    <Dialog.Content aria-describedby={undefined} onOpenAutoFocus={(e) => { e.preventDefault(); const first = window.matchMedia('(pointer: fine)').matches ? body.current?.querySelector<HTMLElement>('input:not(:disabled):not([data-auto]), select:not(:disabled), button:not(:disabled)') : null; (first ?? (e.currentTarget as HTMLElement)).focus(); }}
      className={cn('fixed z-50 flex flex-col overflow-hidden bg-white shadow-2xl focus:outline-none', place === 'side' ? 'slide inset-y-0 right-0 w-full max-w-[460px] sm:rounded-l-2xl' : 'pop inset-0 sm:inset-auto sm:left-1/2 sm:top-1/2 sm:max-h-[92dvh] sm:w-[calc(100vw-2rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl', place === 'center' && (wide ? 'sm:max-w-6xl' : 'sm:max-w-5xl'))}>
      <form noValidate onSubmit={onSubmit} onInput={() => setTyped(true)} className="flex min-h-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b bg-slate-50/80 px-4 py-2.5"><Tile {...lookOf(path)} /><div className="min-w-0 flex-1"><Dialog.Title className="display truncate text-lg font-semibold leading-tight">{title}</Dialog.Title>{sub && <p className="truncate text-xs text-muted">{sub}</p>}</div><Button variant="ghost" size="iconSm" aria-label="Close" onClick={leave}><X /></Button></header>
        <div ref={body} className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">{children}</div>
        {fail && <div className="px-4 pb-2"><ErrorBox message={fail} /></div>}
        <footer className={cn('flex flex-wrap items-center gap-x-4 gap-y-2 border-t px-4 py-2.5', ask ? 'bg-amber-50' : 'bg-slate-50/80')}>{ask ? <><p role="alert" className="flex-1 font-medium text-amber-950">Close without saving what you typed?</p><Button variant="outline" onClick={() => setAsk(false)}>Keep editing</Button><Button variant="danger" onClick={close}>Discard</Button></>
          : <>{summary && <div className="w-full min-w-0 sm:w-auto">{summary}</div>}<div className={cn('ml-auto flex gap-2', place === 'side' && 'w-full [&>button]:flex-1')}><Button variant="outline" onClick={leave}>Cancel</Button><Button type="submit" loading={busy} disabled={!onSubmit}>{saveLabel}</Button></div></>}</footer>
      </form></Dialog.Content></Dialog.Portal></Dialog.Root>;
}
/** A titled group of fields, without a box round it, so a form stays short. */
export const FormPart = ({ title, action, children }: { title?: string; action?: ReactNode; children: ReactNode }) => <section className="mb-3 last:mb-0">{title && <div className="mb-2 flex min-h-7 items-center gap-3"><h3 className="display text-[15px] font-semibold">{title}</h3><span className="h-px flex-1 bg-line" aria-hidden="true" />{action}</div>}{children}</section>;
