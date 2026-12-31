'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { approverMappingSchema } from '@ppl/shared';
import { DataTable } from '@/components/data-table';
import { ConfirmDialog, FormDialog } from '@/components/form-dialog';
import { useTypes } from '@/components/type-picker';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import type { Named, Person, Role, UserOption, Zone } from '@/lib/types';
interface M { id: string; roleId: string; userId: string; zoneId: string | null; regionId: string | null; cityId: string | null; pplTypeId: string | null; role: Named; user: Person & { isActive: boolean }; zone: Named | null; region: Named | null; city: Named | null; pplType: Named | null }
export default function ApproversPage() {
  const qc = useQueryClient(); const types = useTypes(); const [edit, setEdit] = useState<M | 'new' | null>(null); const [del, setDel] = useState<M | null>(null);
  const { data } = useQuery({ queryKey: ['mappings'], queryFn: () => api.get<M[]>('/approver-mappings') }); const { data: roles } = useQuery({ queryKey: ['roles'], queryFn: () => api.get<Role[]>('/roles') });
  const { data: people } = useQuery({ queryKey: ['user-options'], queryFn: () => api.get<UserOption[]>('/users/options') }); const { data: zones } = useQuery({ queryKey: ['areas'], queryFn: () => api.get<Zone[]>('/master/areas') });
  const done = () => qc.invalidateQueries({ queryKey: ['mappings'] }); const o = (first: string, l?: Named[]) => [{ value: '', label: first }, ...(l ?? []).map((x) => ({ value: x.id, label: x.name }))]; const regions = zones?.flatMap((z) => z.regions);
  const cols: ColumnDef<M, any>[] = [{ id: 'r', header: 'Role', cell: ({ row }) => row.original.role.name }, { id: 'u', header: 'Approver', cell: ({ row: { original: m } }) => <>{m.user.fullName} {!m.user.isActive && <Badge tone="bad">Disabled: counts as vacant</Badge>}</> }, { id: 's', header: 'Area', cell: ({ row: { original: m } }) => m.city?.name ?? m.region?.name ?? m.zone?.name ?? 'Everywhere' }, { id: 't', header: 'PPL type', cell: ({ row }) => row.original.pplType?.name ?? 'All' }, { id: 'a', header: '', cell: ({ row }) => <div className="flex justify-end gap-1"><Button size="sm" variant="outline" onClick={() => setEdit(row.original)}>Edit</Button><Button size="sm" variant="outline" onClick={() => setDel(row.original)}>Remove</Button></div> }];
  const m = edit === 'new' ? null : edit;
  return (<><div className="mb-4 flex items-start justify-between"><div><h1>Approvers</h1><p className="text-muted-foreground">Who holds each approval role. The most specific area wins. ASMs are set per city under Master data.</p></div><Button onClick={() => setEdit('new')}><Plus />Add approver</Button></div><DataTable columns={cols} rows={data} loading={!data} />
    {edit && roles && people && zones && types && <FormDialog title={m ? 'Edit approver' : 'Add approver'} schema={approverMappingSchema} values={{ roleId: m?.roleId ?? '', userId: m?.userId ?? '', zoneId: m?.zoneId ?? '', regionId: m?.regionId ?? '', cityId: m?.cityId ?? '', pplTypeId: m?.pplTypeId ?? '' }} fields={[{ name: 'roleId', label: 'Role', type: 'select', options: o('Choose...', roles) }, { name: 'userId', label: 'Person', type: 'select', options: o('Choose...', people.map((p) => ({ id: p.id, name: p.fullName }))) }, { name: 'zoneId', label: 'Zone', type: 'select', options: o('Any', zones), hint: 'Choose at most one of zone, region and city' }, { name: 'regionId', label: 'Region', type: 'select', options: o('Any', regions) }, { name: 'cityId', label: 'City', type: 'select', options: o('Any', regions?.flatMap((r) => r.cities)) }, { name: 'pplTypeId', label: 'PPL type', type: 'select', options: o('All', types) }]} onClose={() => setEdit(null)} onSave={async (v) => { await (m ? api.put(`/approver-mappings/${m.id}`, v) : api.post('/approver-mappings', v)); await done(); }} />}
    {del && <ConfirmDialog title="Remove this approver?" text={`${del.user.fullName} - ${del.role.name}. Requests already in approval keep their approver.`} action="Remove" destructive onClose={() => setDel(null)} onConfirm={async () => { await api.del(`/approver-mappings/${del.id}`); await done(); }} />}</>);
}
