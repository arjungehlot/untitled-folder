import { useState } from 'react';
import { toast } from 'sonner';
import { Button, Card, ErrorBox, Loading, PageHeader } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { useFetch } from '@/lib/utils';
import { can } from '@/store/auth';
import { ReportTable } from './Reports';
import { SECTIONS, SettingFields } from './SettingsPage';

export function CostingPage() {
  const { data: s, error, reload } = useFetch('/settings'); const rep = useFetch(can('reports:view') ? '/reports/batch-costing' : null); const [v, setV] = useState<any>(null); const [busy, setBusy] = useState(false); if (error) return <ErrorBox message={error} />; if (!s) return <Loading />; const val = v ?? s.costing; const edit = can('costing:edit');
  const save = async () => { setBusy(true); try { await api.put('/settings/costing', val); toast.success('Costing rules saved. They apply to batches completed from now on.'); setV(null); void reload(); } catch (e) { toast.error(errorText(e)); } finally { setBusy(false); } };
  return <><PageHeader title="Manufacturing Costing" sub="Seed, labour, power and overhead are one joint cost. It is split between oil and cake by their relative sales value.">{edit && v && <><Button variant="outline" onClick={() => setV(null)}>Discard</Button><Button loading={busy} onClick={() => void save()}>Save rules</Button></>}</PageHeader><div className="space-y-4"><Card title="Costing rules"><SettingFields section={SECTIONS.find((x) => x.key === 'costing')!} value={val} onChange={setV} disabled={!edit} /></Card>{rep.data && <Card title={`Completed batches, ${rep.data.period}`}><ReportTable data={rep.data} /><p className="px-4 py-3 text-muted">{rep.data.note}</p></Card>}</div></>;
}
