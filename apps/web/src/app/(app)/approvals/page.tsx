'use client';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { DataTable } from '@/components/data-table';
import { pplColumns } from '@/components/ppl-list';
import { api } from '@/lib/api';
import type { Page, PplRow } from '@/lib/types';
export default function Approvals() {
  const [page, setPage] = useState(1);
  const { data, isLoading } = useQuery({ queryKey: ['inbox', page], queryFn: () => api.get<Page<PplRow>>(`/ppl/inbox?page=${page}`), placeholderData: keepPreviousData });
  return <><h1>Approvals</h1><p className="mb-4 text-muted-foreground">Requests that wait for your decision, oldest first.</p><DataTable columns={pplColumns.map((c) => ({ ...c, enableSorting: false }))} rows={data?.items} total={data?.total} page={page} onPage={setPage} loading={isLoading} empty="Nothing waits for your approval" /></>;
}
