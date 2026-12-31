'use client';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { ColumnDef, SortingState } from '@tanstack/react-table';
import { Download } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { PPL_STATUSES } from '@ppl/shared';
import { api, query } from '@/lib/api';
import type { Page, PplRow, PplType, Zone } from '@/lib/types';
import { dateTime, rupiah } from '@/lib/utils';
import { DataTable } from './data-table';
import { useCan } from './providers';
import { Badge, StatusBadge, statusLabel } from './ui/badge';
import { Button } from './ui/button';
import { Input, NativeSelect } from './ui/input';

const overdue = (d?: string | null) => !!d && new Date(d) < new Date();
export const pplColumns: ColumnDef<PplRow, any>[] = [
  { id: 'pplNumber', header: 'PPL', enableSorting: true, cell: ({ row: { original: r } }) => <div className="max-w-sm"><Link className="font-medium text-primary hover:underline" href={`/ppl/${r.id}`}>{r.pplNumber}</Link><div className="truncate text-xs text-muted-foreground" title={r.title}>{r.title}</div></div> },
  { id: 'type', header: 'Type', cell: ({ row }) => row.original.pplType.name },
  { id: 'city', header: 'Area', cell: ({ row: { original: r } }) => <>{r.city.name}<div className="text-xs text-muted-foreground">{r.city.region.name}</div></> },
  { id: 'requester', header: 'Requester', cell: ({ row }) => row.original.requester.fullName },
  { id: 'totalAmount', header: 'Total', enableSorting: true, cell: ({ row }) => <span className="whitespace-nowrap tabular-nums">{rupiah(row.original.totalAmount)}</span> },
  { id: 'status', header: 'Status', enableSorting: true, cell: ({ row: { original: r } }) => { const s = r.instances[0]?.steps[0]; return <><StatusBadge value={r.status} />{s && <div className="mt-1 text-xs text-muted-foreground">{s.approver?.fullName ?? s.name} {overdue(s.dueAt) && <Badge tone="warn">Overdue</Badge>}</div>}</>; } },
  { id: 'submittedAt', header: 'Submitted', enableSorting: true, cell: ({ row }) => <span className="whitespace-nowrap">{dateTime(row.original.submittedAt)}</span> },
];
export type Filters = Partial<Record<'search' | 'status' | 'pplTypeId' | 'zoneId' | 'regionId' | 'from' | 'to' | 'mine', string>>;
export function FilterBar({ value, onChange, withStatus = true, children }: { value: Filters; onChange: (f: Filters) => void; withStatus?: boolean; children?: React.ReactNode }) {
  const [text, setText] = useState(value.search ?? '');
  const { data: types } = useQuery({ queryKey: ['types'], queryFn: () => api.get<PplType[]>('/ppl-types') });
  const { data: zones } = useQuery({ queryKey: ['areas'], queryFn: () => api.get<Zone[]>('/master/areas') });
  const set = (p: Filters) => onChange({ ...value, ...p });
  useEffect(() => { if (text === (value.search ?? '')) return; const t = setTimeout(() => set({ search: text }), 300); return () => clearTimeout(t); }); // wait until typing stops
  const pick = 'w-auto';
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <Input type="search" aria-label="Search" placeholder="Number, title, outlet, requester" className="w-64" value={text} onChange={(e) => setText(e.target.value)} />
      {withStatus && <NativeSelect aria-label="Status" className={pick} value={value.status ?? ''} onChange={(e) => set({ status: e.target.value })}><option value="">All statuses</option>{PPL_STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</NativeSelect>}
      <NativeSelect aria-label="Type" className={pick} value={value.pplTypeId ?? ''} onChange={(e) => set({ pplTypeId: e.target.value })}><option value="">All types</option>{types?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</NativeSelect>
      <NativeSelect aria-label="Area" className={pick} value={value.regionId ? `r:${value.regionId}` : value.zoneId ? `z:${value.zoneId}` : ''} onChange={(e) => { const [k, v] = e.target.value.split(':'); set({ zoneId: k === 'z' ? v : '', regionId: k === 'r' ? v : '' }); }}><option value="">All areas</option>{zones?.map((z) => <optgroup key={z.id} label={z.name}><option value={`z:${z.id}`}>All of {z.name}</option>{z.regions.map((r) => <option key={r.id} value={`r:${r.id}`}>{r.name}</option>)}</optgroup>)}</NativeSelect>
      <label className="flex items-center gap-1 text-xs text-muted-foreground">Created from<Input type="date" className="w-36" value={value.from ?? ''} onChange={(e) => set({ from: e.target.value })} /></label>
      <label className="flex items-center gap-1 text-xs text-muted-foreground">to<Input type="date" className="w-36" value={value.to ?? ''} onChange={(e) => set({ to: e.target.value })} /></label>
      {children}
    </div>
  );
}
export function PplList() {
  const can = useCan();
  const [filter, setFilter] = useState<Filters>({}); const [page, setPage] = useState(1); const [busy, setBusy] = useState(false);
  const [sorting, setSorting] = useState<SortingState>([]);
  const s = sorting[0];
  const q = query({ ...filter, page, sort: s?.id, order: s && (s.desc ? 'desc' : 'asc') });
  const { data, isLoading, error } = useQuery({ queryKey: ['ppl', 'list', q], queryFn: () => api.get<Page<PplRow>>(`/ppl${q}`), placeholderData: keepPreviousData });
  return (<>
    <FilterBar value={filter} onChange={(f) => { setFilter(f); setPage(1); }}>
      {can('ppl.create') && <label className="flex items-center gap-1.5"><input type="checkbox" className="size-4" checked={filter.mine === 'true'} onChange={(e) => { setFilter({ ...filter, mine: e.target.checked ? 'true' : '' }); setPage(1); }} />Only mine</label>}
      {can('ppl.export') && <Button variant="outline" className="ml-auto" disabled={busy} onClick={async () => { setBusy(true); try { await api.download(`/ppl/export${query(filter)}`); } catch (e) { toast.error((e as Error).message); } setBusy(false); }}><Download />Excel</Button>}
    </FilterBar>
    <DataTable columns={pplColumns} rows={data?.items} total={data?.total} page={page} onPage={setPage} sorting={sorting} onSort={(x) => { setSorting(x); setPage(1); }} loading={isLoading} empty={error ? (error as Error).message : 'No PPL matches this filter'} />
  </>);
}
