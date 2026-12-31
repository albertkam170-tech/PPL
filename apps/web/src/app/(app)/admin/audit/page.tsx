'use client';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { DataTable } from '@/components/data-table';
import { Input } from '@/components/ui/input';
import { api, query } from '@/lib/api';
import type { Page } from '@/lib/types';
import { dateTime } from '@/lib/utils';
interface L { id: string; action: string; entity: string; entityId: string | null; detail: unknown; ip: string | null; createdAt: string; user: { fullName: string } | null }
export default function AuditPage() {
  const [page, setPage] = useState(1); const [f, setF] = useState({ search: '', action: '', from: '', to: '' }); const set = (p: Partial<typeof f>) => { setF({ ...f, ...p }); setPage(1); }; const q = query({ ...f, action: f.action.trim().toUpperCase(), page });
  const { data, isLoading } = useQuery({ queryKey: ['audit', q], queryFn: () => api.get<Page<L>>(`/audit-logs${q}`), placeholderData: keepPreviousData });
  return (<><h1 className="mb-4">Audit log</h1><div className="mb-4 flex flex-wrap gap-2"><Input className="w-56" placeholder="User" aria-label="User" value={f.search} onChange={(e) => set({ search: e.target.value })} /><Input className="w-56" placeholder="Action, e.g. PPL_APPROVED" aria-label="Action" value={f.action} onChange={(e) => set({ action: e.target.value })} /><Input type="date" aria-label="From" className="w-40" value={f.from} onChange={(e) => set({ from: e.target.value })} /><Input type="date" aria-label="To" className="w-40" value={f.to} onChange={(e) => set({ to: e.target.value })} /></div>
    <DataTable rows={data?.items} total={data?.total} page={page} onPage={setPage} loading={isLoading} columns={[{ id: 't', header: 'Time', cell: ({ row }) => <span className="whitespace-nowrap">{dateTime(row.original.createdAt)}</span> }, { id: 'u', header: 'User', cell: ({ row }) => row.original.user?.fullName ?? 'System' }, { id: 'a', header: 'Action', cell: ({ row }) => row.original.action }, { id: 'e', header: 'Record', cell: ({ row }) => <>{row.original.entity}<div className="text-xs text-muted-foreground">{row.original.entityId}</div></> }, { id: 'i', header: 'IP', cell: ({ row }) => row.original.ip }, { id: 'd', header: 'Detail', cell: ({ row }) => row.original.detail ? <details className="max-w-md text-xs"><summary className="cursor-pointer">Show</summary><pre className="whitespace-pre-wrap break-all">{JSON.stringify(row.original.detail, null, 1)}</pre></details> : null }]} /></>);
}
