'use client';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { PERMISSIONS, rolePermissionsSchema, setPasswordSchema, userSchema } from '@ppl/shared';
import { DataTable } from '@/components/data-table';
import { FormDialog } from '@/components/form-dialog';
import { useCan } from '@/components/providers';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { api, query } from '@/lib/api';
import type { Page, Role } from '@/lib/types';
import { dateTime } from '@/lib/utils';
interface U { id: string; username: string; fullName: string; email: string | null; isActive: boolean; hasPassword: boolean; lastLoginAt: string | null; roles: { id: string; code: string; name: string }[] }
export default function UsersPage() {
  const qc = useQueryClient(); const can = useCan(); const [page, setPage] = useState(1); const [search, setSearch] = useState('');
  const [edit, setEdit] = useState<U | 'new' | null>(null); const [pw, setPw] = useState<U | null>(null); const [role, setRole] = useState<Role | null>(null);
  const { data, isLoading } = useQuery({ queryKey: ['users', page, search], queryFn: () => api.get<Page<U>>(`/users${query({ page, search })}`), placeholderData: keepPreviousData });
  const { data: roles } = useQuery({ queryKey: ['roles'], queryFn: () => api.get<Role[]>('/roles') });
  const done = () => Promise.all([qc.invalidateQueries({ queryKey: ['users'] }), qc.invalidateQueries({ queryKey: ['roles'] }), qc.invalidateQueries({ queryKey: ['user-options'] })]);
  const columns: ColumnDef<U, any>[] = [
    { id: 'n', header: 'Name', cell: ({ row: { original: u } }) => <><b className="font-medium">{u.fullName}</b><div className="text-xs text-muted-foreground">{u.username}</div></> }, { id: 'e', header: 'E-mail', cell: ({ row }) => row.original.email ?? <span className="text-muted-foreground">Not set</span> },
    { id: 'r', header: 'Roles', cell: ({ row }) => <div className="flex flex-wrap gap-1">{row.original.roles.map((r) => <Badge key={r.id}>{r.code}</Badge>)}</div> },
    { id: 's', header: 'Status', cell: ({ row: { original: u } }) => !u.isActive ? <Badge tone="bad">Disabled</Badge> : u.hasPassword ? <Badge tone="good">Active</Badge> : <Badge tone="warn">No password yet</Badge> }, { id: 'l', header: 'Last sign-in', cell: ({ row }) => dateTime(row.original.lastLoginAt) },
    { id: 'a', header: '', cell: ({ row }) => <div className="flex justify-end gap-1"><Button variant="outline" size="sm" onClick={() => setEdit(row.original)}>Edit</Button><Button variant="outline" size="sm" onClick={() => setPw(row.original)}>Password</Button></div> },
  ];
  const u = edit === 'new' ? null : edit;
  return (<>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><h1>Users & roles</h1><div className="flex gap-2"><Input type="search" aria-label="Search users" placeholder="Search" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} /><Button onClick={() => setEdit('new')}><Plus />Add user</Button></div></div>
    <DataTable columns={columns} rows={data?.items} total={data?.total} page={page} onPage={setPage} loading={isLoading} />
    <Card className="mt-6"><CardHeader title="Roles" /><ul className="divide-y">{roles?.map((r) => <li key={r.id} className="flex items-center justify-between gap-4 py-2"><div><b className="font-medium">{r.name}</b> <span className="text-xs text-muted-foreground">{r.users} user(s)</span><div className="text-xs text-muted-foreground">{r.permissions.join(', ')}</div></div>{can('role.manage') && <Button variant="outline" size="sm" onClick={() => setRole(r)}>Permissions</Button>}</li>)}</ul></Card>
    {edit && roles && <FormDialog title={u ? 'Edit user' : 'Add user'} schema={userSchema} values={u ? { ...u, email: u.email ?? '', roleIds: u.roles.map((r) => r.id) } : { username: '', fullName: '', email: '', isActive: true, roleIds: [] }} fields={[{ name: 'fullName', label: 'Full name' }, { name: 'username', label: 'User name' }, { name: 'email', label: 'E-mail', hint: 'Needed to receive e-mail notifications' }, { name: 'roleIds', label: 'Roles', type: 'checks', options: roles.map((r) => ({ value: r.id, label: r.name })) }, { name: 'isActive', label: 'Active', type: 'checkbox' }]} onClose={() => setEdit(null)} onSave={async (v) => { await (u ? api.put(`/users/${u.id}`, v) : api.post('/users', v)); await done(); }} />}
    {pw && <FormDialog title={`Set a password for ${pw.fullName}`} description="Give it to the user personally. It must be changed at the next sign-in, and it ends all current sessions." schema={setPasswordSchema} values={{ password: '' }} fields={[{ name: 'password', label: 'Temporary password', type: 'password', hint: 'At least 12 characters, with upper case, lower case and a digit' }]} onClose={() => setPw(null)} onSave={async (v) => { await api.post(`/users/${pw.id}/password`, v); await done(); }} />}
    {role && <FormDialog title={role.name} schema={rolePermissionsSchema} values={{ permissions: role.permissions }} fields={[{ name: 'permissions', label: 'Permissions', type: 'checks', options: Object.entries(PERMISSIONS).map(([value, label]) => ({ value, label })) }]} onClose={() => setRole(null)} onSave={async (v) => { await api.put(`/roles/${role.id}/permissions`, v); await done(); }} />}
  </>);
}
