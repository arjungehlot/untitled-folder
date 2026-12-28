import { Printer } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button, ErrorBox, Loading, Modal } from '@/components/ui';
import { fetchPdf } from '@/lib/api';

export function PdfButton({ type, id, label }: { type: string; id: string; label: string }) {
  const [open, setOpen] = useState(false); return <><Button variant="outline" onClick={() => setOpen(true)}><Printer />{label}</Button>{open && <Viewer type={type} id={id} label={label} onClose={() => setOpen(false)} />}</>;
}
function Viewer({ type, id, label, onClose }: { type: string; id: string; label: string; onClose: () => void }) {
  const [doc, setDoc] = useState<{ url: string; name: string } | null>(null); const [err, setErr] = useState(''); const frame = useRef<HTMLIFrameElement>(null); const asked = useRef(false);
  useEffect(() => { if (asked.current) return; asked.current = true; fetchPdf(type, id).then(setDoc).catch((e: Error) => setErr(e.message)); }, [type, id]);
  useEffect(() => () => { if (doc) URL.revokeObjectURL(doc.url); }, [doc]);
  return <Modal open wide onClose={onClose} title={label} footer={doc && <><Button onClick={() => frame.current?.contentWindow?.print()}><Printer />Print or save as PDF</Button></>}>{err ? <ErrorBox message={err} /> : doc ? <iframe ref={frame} src={doc.url} title={label} className="h-[68vh] w-full rounded border" /> : <Loading label="Preparing document" />}</Modal>;
}
