'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { workflowSchema } from '@ppl/shared';
import { ConfirmDialog } from '@/components/form-dialog';
import { TypePicker } from '@/components/type-picker';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Label, NativeSelect } from '@/components/ui/input';
import { api, ApiError } from '@/lib/api';
import type { Role, UserOption } from '@/lib/types';
interface S { name: string; roleId: string; approverSource: string; userId: string | null; vacantPolicy: string; minAmount: string | null; slaHours: number }
interface Ver { id: string; version: number; status: string; steps: S[] }
type V = { steps: { name: string; roleId: string; approverSource: string; userId: string; vacantPolicy: string; minAmount: string; slaHours: number }[] };
const SOURCE: Record<string, string> = { PIC_MANAGER: 'ASM of the city (PIC area)', MAPPING: 'Approver list (Approvers page)', USER: 'A fixed person' };
function Builder({ typeId, version, roles, people, onDone }: { typeId: string; version?: Ver; roles: Role[]; people: UserOption[]; onDone: () => Promise<unknown> }) {
  const f = useForm<V>({ defaultValues: { steps: version?.steps.map((s) => ({ name: s.name, roleId: s.roleId, approverSource: s.approverSource, userId: s.userId ?? '', vacantPolicy: s.vacantPolicy, minAmount: s.minAmount === null ? '' : String(Number(s.minAmount)), slaHours: s.slaHours })) ?? [] } });
  const list = useFieldArray({ control: f.control, name: 'steps' }); const w = f.watch('steps'); const [err, setErr] = useState('');
  const save = f.handleSubmit(async (v) => {
    const r = workflowSchema.safeParse({ steps: v.steps.map((s) => ({ ...s, minAmount: s.minAmount === '' ? null : Number(s.minAmount), slaHours: Number(s.slaHours) })) });
    const at = (p: PropertyKey[]) => (typeof p[1] === 'number' ? `Step ${p[1] + 1}: ` : '');
    if (!r.success) { setErr(r.error.issues.map((i) => at(i.path) + i.message).join('; ')); return; }
    try { await api.put(`/ppl-types/${typeId}/workflow/draft`, r.data); setErr(''); toast.success('Draft saved. Publish it to use it.'); await onDone(); } catch (e) { setErr(e instanceof ApiError && e.errors[0] ? e.errors[0].message : (e as Error).message); }
  });
  return <form onSubmit={save} className="space-y-3" noValidate>{list.fields.map((x, i) => { const n = (k: string) => `s${i}${k}`; const last = i === list.fields.length - 1; return <Card key={x.id} className="grid items-end gap-3 p-4 sm:grid-cols-6">
    <div className="flex items-center justify-between sm:col-span-6"><b className="font-medium">Step {i + 1}{last && ' (final approval)'}</b><span><Button variant="ghost" size="icon" aria-label="Move up" disabled={!i} onClick={() => list.swap(i, i - 1)}><ArrowUp /></Button><Button variant="ghost" size="icon" aria-label="Move down" disabled={last} onClick={() => list.swap(i, i + 1)}><ArrowDown /></Button><Button variant="ghost" size="icon" aria-label={`Remove step ${i + 1}`} onClick={() => list.remove(i)}><Trash2 /></Button></span></div>
    <div className="sm:col-span-2"><Label htmlFor={n('n')}>Name</Label><Input id={n('n')} {...f.register(`steps.${i}.name`)} /></div><div className="sm:col-span-2"><Label htmlFor={n('r')}>Role</Label><NativeSelect id={n('r')} {...f.register(`steps.${i}.roleId`)}><option value="">Choose...</option>{roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</NativeSelect></div>
    <div className="sm:col-span-2"><Label htmlFor={n('a')}>Approver</Label><NativeSelect id={n('a')} {...f.register(`steps.${i}.approverSource`)}>{Object.entries(SOURCE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</NativeSelect></div>
    {w[i]?.approverSource === 'USER' && <div className="sm:col-span-2"><Label htmlFor={n('u')}>Person</Label><NativeSelect id={n('u')} {...f.register(`steps.${i}.userId`)}><option value="">Choose...</option>{people.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}</NativeSelect></div>}
    <div className="sm:col-span-2"><Label htmlFor={n('v')}>If the position is vacant</Label><NativeSelect id={n('v')} {...f.register(`steps.${i}.vacantPolicy`)}><option value="SKIP">Skip the step and record it</option><option value="BLOCK">Refuse the submission</option></NativeSelect></div>
    <div className="sm:col-span-2"><Label htmlFor={n('m')}>Only from total (Rp)</Label><Input id={n('m')} type="number" min={0} placeholder="Always" {...f.register(`steps.${i}.minAmount`)} /></div><div className="sm:col-span-2"><Label htmlFor={n('h')}>Decide within (hours)</Label><Input id={n('h')} type="number" min={1} {...f.register(`steps.${i}.slaHours`)} /></div>
  </Card>; })}{err && <p role="alert" className="text-destructive">{err}</p>}<div className="flex justify-between"><Button variant="outline" onClick={() => list.append({ name: '', roleId: '', approverSource: 'MAPPING', userId: '', vacantPolicy: 'BLOCK', minAmount: '', slaHours: 48 })}><Plus />Add step</Button><Button type="submit" disabled={f.formState.isSubmitting}>Save draft</Button></div></form>;
}
export default function WorkflowsPage() {
  const qc = useQueryClient(); const [typeId, setTypeId] = useState(''); const [ask, setAsk] = useState(false);
  const { data } = useQuery({ queryKey: ['workflow', typeId], enabled: !!typeId, refetchOnWindowFocus: false, queryFn: () => api.get<{ versions: Ver[] }>(`/ppl-types/${typeId}/workflow`) });
  const { data: roles } = useQuery({ queryKey: ['roles'], queryFn: () => api.get<Role[]>('/roles') }); const { data: people } = useQuery({ queryKey: ['user-options'], queryFn: () => api.get<UserOption[]>('/users/options') });
  const latest = data?.versions[0]; const draft = latest?.status === 'DRAFT' ? latest : null; const done = () => qc.invalidateQueries({ queryKey: ['workflow'] });
  return (<><div className="mb-4 flex flex-wrap items-center gap-2"><h1 className="mr-auto">Approval workflows</h1><TypePicker value={typeId} onChange={setTypeId} />{draft && <Button onClick={() => setAsk(true)}>Publish version {draft.version}</Button>}</div>
    {data && roles && people && <><div className="mb-4 flex flex-wrap gap-3 text-xs">{data.versions.map((v) => <span key={v.id} className="flex items-center gap-1.5">Version {v.version} <StatusBadge value={v.status} /></span>)}</div><Builder key={`${typeId}-${latest?.id}`} typeId={typeId} version={latest} roles={roles} people={people} onDone={done} /></>}
    {ask && draft && <ConfirmDialog title={`Publish version ${draft.version}?`} text="New submissions follow this workflow. Requests that are already in approval keep their route. Save your changes first." action="Publish" onClose={() => setAsk(false)} onConfirm={async () => { await api.post(`/workflow-versions/${draft.id}/publish`); toast.success('Published'); await done(); }} />}</>);
}
