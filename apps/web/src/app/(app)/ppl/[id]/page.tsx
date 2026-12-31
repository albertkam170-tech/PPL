'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Download, Pencil, RotateCcw, Trash2, X } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { cancelSchema, decisionSchema, type Settings } from '@ppl/shared';
import { Attachments } from '@/components/attachments';
import { ConfirmDialog, FormDialog, Message } from '@/components/form-dialog';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Label, Input, Textarea } from '@/components/ui/input';
import { api } from '@/lib/api';
import type { FullPpl, Step, UserOption } from '@/lib/types';
import { dateTime, day, percent, rupiah, show } from '@/lib/utils';

const Row = ({ k, children }: { k: string; children: React.ReactNode }) => <div className="grid grid-cols-[10rem_1fr] gap-3 py-1 max-sm:grid-cols-1 max-sm:gap-0"><dt className="text-muted-foreground">{k}</dt><dd className="whitespace-pre-line break-words">{children || '-'}</dd></div>;
type Decision = 'APPROVED' | 'REJECTED' | 'REVISION';
const WORDS: Record<Decision, [string, string]> = { APPROVED: ['Approve this PPL?', 'Approve'], REVISION: ['Send back for revision', 'Request revision'], REJECTED: ['Reject this PPL', 'Reject'] };

function DecisionDialog({ id, decision, onClose, onDone }: { id: string; decision: Decision; onClose: () => void; onDone: () => Promise<unknown> }) {
  const f = useForm({ resolver: zodResolver(decisionSchema), defaultValues: { decision, comment: '' } });
  const [title, action] = WORDS[decision];
  return <Dialog open onClose={onClose} title={title} description={decision === 'REJECTED' ? 'A rejected PPL is closed and cannot be submitted again.' : undefined}><form className="space-y-3" onSubmit={f.handleSubmit(async (v) => { try { await api.post(`/ppl/${id}/decision`, v); await onDone(); toast.success('Your decision is recorded'); onClose(); } catch (e) { toast.error((e as Error).message); void onDone(); } })}>
    <div className="space-y-1"><Label htmlFor="c">{decision === 'APPROVED' ? 'Note (optional)' : 'Reason'}</Label><Textarea id="c" autoFocus {...f.register('comment')} /><Message>{f.formState.errors.comment?.message}</Message></div>
    <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Back</Button><Button type="submit" variant={decision === 'REJECTED' ? 'destructive' : 'default'} disabled={f.formState.isSubmitting}>{action}</Button></div></form></Dialog>;
}
function Realisation({ ppl, onDone }: { ppl: FullPpl; onDone: () => Promise<unknown> }) {
  const f = useForm({ defaultValues: { hoRemarks: ppl.hoRemarks ?? '', budgets: ppl.budgets.map((b) => ({ id: b.id, actual: b.actualAmount === null ? '' : String(Number(b.actualAmount)) })) } });
  return <Card><CardHeader title="Realisation" hint="Filled in by head office during the claim." /><form className="space-y-3" onSubmit={f.handleSubmit(async (v) => { try { await api.put(`/ppl/${ppl.id}/realisation`, { hoRemarks: v.hoRemarks, budgets: v.budgets.map((b) => ({ id: b.id, actualAmount: b.actual === '' ? null : Number(b.actual) })) }); toast.success('Saved'); await onDone(); } catch (e) { toast.error((e as Error).message); } })}>
    {ppl.budgets.map((b, i) => <div key={b.id} className="space-y-1"><Label htmlFor={b.id}>{b.brand?.name ?? 'General'}: realised cost (approved {rupiah(b.approvedAmount)})</Label><Input id={b.id} type="number" min={0} step="any" {...f.register(`budgets.${i}.actual`)} /></div>)}
    <div className="space-y-1"><Label htmlFor="ho">Remarks (diisi oleh HO)</Label><Textarea id="ho" {...f.register('hoRemarks')} /></div><Button type="submit" disabled={f.formState.isSubmitting}>Save realisation</Button></form></Card>;
}
export default function PplPage() {
  const { id } = useParams<{ id: string }>(); const router = useRouter(); const qc = useQueryClient();
  const [decision, setDecision] = useState<Decision | null>(null); const [dialog, setDialog] = useState<'cancel' | 'delete' | null>(null); const [step, setStep] = useState<Step | null>(null);
  const { data: p, error } = useQuery({ queryKey: ['ppl', id], queryFn: () => api.get<FullPpl>(`/ppl/${id}`) });
  const { data: settings } = useQuery({ queryKey: ['settings'], queryFn: () => api.get<Settings>('/settings') });
  const { data: people } = useQuery({ queryKey: ['user-options'], enabled: !!step, queryFn: () => api.get<UserOption[]>('/users/options') });
  if (error) return <p className="text-destructive">{(error as Error).message}</p>;
  if (!p || !settings) return <p>Loading...</p>;
  const done = () => Promise.all([qc.invalidateQueries({ queryKey: ['ppl'] }), qc.invalidateQueries({ queryKey: ['inbox'] })]);
  const { fields, sections, claimTerms } = p.template;
  return (<>
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div><div className="flex items-center gap-3"><h1>{p.pplNumber}</h1><StatusBadge value={p.status} />{p.revisionNo > 0 && <span className="text-xs text-muted-foreground">Revision {p.revisionNo}</span>}</div><p className="text-muted-foreground">{p.pplType.name} - {p.title}</p></div>
      <div className="flex flex-wrap gap-2">
        {p.can.decide && <><Button onClick={() => setDecision('APPROVED')}><Check />Approve</Button><Button variant="outline" onClick={() => setDecision('REVISION')}><RotateCcw />Request revision</Button><Button variant="destructive" onClick={() => setDecision('REJECTED')}><X />Reject</Button></>}
        {p.can.edit && <Button asChild><Link href={`/ppl/${id}/edit`}><Pencil />Edit{p.can.submit ? ' and submit' : ''}</Link></Button>}
        <Button variant="outline" onClick={() => api.download(`/ppl/${id}/pdf`).catch((e) => toast.error(e.message))}><Download />PDF</Button>
        {p.can.cancel && <Button variant="outline" onClick={() => setDialog('cancel')}>Cancel PPL</Button>}
        {p.can.delete && <Button variant="outline" onClick={() => setDialog('delete')}><Trash2 />Delete</Button>}
      </div>
    </div>
    {p.cancelReason && <p className="mb-4 rounded-md border bg-card p-3">Cancelled: {p.cancelReason}</p>}
    <div className="grid items-start gap-4 lg:grid-cols-[1fr_20rem]">
      <div className="min-w-0 space-y-4">
        <Card><CardHeader title="Request" /><dl>
          <Row k="Requester">{p.requester.fullName}</Row><Row k="Area">{`${p.city.name}, ${p.city.region.name} (${p.city.region.zone.name})`}</Row><Row k="Periode">{`${day(p.periodStart)} - ${day(p.periodEnd)}`}</Row>
          {p.previousPpl && <Row k="Perpanjangan dari"><Link className="text-primary hover:underline" href={`/ppl/${p.previousPpl.id}`}>{p.previousPpl.pplNumber}</Link></Row>}
          <Row k="Latar belakang">{p.background}</Row><Row k="Tujuan">{p.purpose}</Row><Row k="Catatan">{p.notes}</Row>
          {fields.filter((f) => f.section === 'HEADER').map((f) => <Row key={f.key} k={f.label}>{show(f, p.headerData[f.key])}</Row>)}
          {p.taxObject && <Row k="Objek pajak">{`${p.taxObject.category} - ${p.taxObject.name}`}</Row>}
        </dl></Card>
        {(['DETAIL', 'SCHEDULE'] as const).map((s) => { const ls = p.details.filter((l) => l.section === s); return !!ls.length && <Card key={s}><CardHeader title={sections[s]?.title ?? s} /><div className="space-y-3">{ls.map((l) => <div key={l.id} className="rounded-md border p-3"><div className="mb-2 font-medium">{l.lineNo}. {[l.outlet?.code, l.outletName, l.brand?.name, l.city?.name].filter(Boolean).join(' - ')}</div><dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2 xl:grid-cols-3">{fields.filter((f) => f.section === s).map((f) => { const v = l.data[f.key]; return v === null || v === undefined || v === '' ? null : <div key={f.key} className={f.type === 'TEXTAREA' ? 'sm:col-span-2 xl:col-span-3' : ''}><dt className="text-xs text-muted-foreground">{f.label}</dt><dd className="whitespace-pre-line break-words">{f.type === 'URL' ? <a className="text-primary underline" href={String(v)} target="_blank" rel="noopener noreferrer">{String(v)}</a> : show(f, v)}</dd></div>; })}</dl></div>)}</div></Card>; })}
        <Attachments ppl={p} maxMb={settings.maxFileSizeMb} />
        {!!claimTerms.length && <Card><CardHeader title="Mekanisme klaim" /><ol className="list-decimal space-y-1 pl-5">{claimTerms.map((t) => <li key={t}>{t}</li>)}</ol></Card>}
      </div>
      <div className="space-y-4">
        <Card><CardHeader title="Cost" /><dl className="space-y-1.5 [&>div]:flex [&>div]:justify-between [&_dd]:tabular-nums [&_dt]:text-muted-foreground">
          <div><dt>Excl. VAT</dt><dd>{rupiah(p.amount)}</dd></div>{Number(p.vatRate) > 0 && <div><dt>VAT {percent(p.vatRate)}</dt><dd>{rupiah(p.vatAmount)}</dd></div>}<div className="border-t pt-1.5 font-semibold"><dt>Total</dt><dd>{rupiah(p.totalAmount)}</dd></div>
          <div><dt>Target sales</dt><dd>{rupiah(p.targetSales)}</dd></div><div><dt>AVG sales</dt><dd>{rupiah(p.avgSales)}</dd></div><div><dt>Cost ratio</dt><dd>{percent(p.costRatio)}</dd></div>
          {p.budgets.length > 1 && p.budgets.map((b) => <div key={b.id}><dt>{b.brand?.name ?? 'General'}</dt><dd>{rupiah(b.totalAmount)}</dd></div>)}
          {p.budgets.some((b) => b.actualAmount !== null) && <div className="border-t pt-1.5"><dt>Realised</dt><dd>{rupiah(p.budgets.reduce((s, b) => s + Number(b.actualAmount ?? 0), 0))}</dd></div>}
        </dl></Card>
        <Card><CardHeader title="Approval" />{!p.instances.length && <p className="text-muted-foreground">Not submitted yet.</p>}
          {p.instances.map((i) => <div key={i.id} className="mb-3 last:mb-0">{p.instances.length > 1 && <div className="mb-2 text-xs font-medium text-muted-foreground">Revision {i.revisionNo}</div>}<ol className="space-y-3">{i.steps.map((s) => <li key={s.id} className="border-l-2 pl-3"><div className="flex items-center justify-between gap-2"><span className="font-medium">{s.name}</span><StatusBadge value={s.status} /></div><div className="text-xs text-muted-foreground">{s.approver?.fullName ?? s.skipReason}{s.status === 'PENDING' && s.dueAt && ` - due ${dateTime(s.dueAt)}`}</div>{s.approvals.map((a) => <div key={a.id} className="text-xs text-muted-foreground">{dateTime(a.createdAt)}{a.comment && <p className="mt-0.5 whitespace-pre-line text-foreground">{a.comment}</p>}</div>)}{p.can.reassign && i.status === 'RUNNING' && ['PENDING', 'WAITING'].includes(s.status) && <Button variant="link" className="h-auto p-0 text-xs" onClick={() => setStep(s)}>Reassign</Button>}</li>)}</ol></div>)}
        </Card>
        {p.can.realise ? <Realisation key={p.lockVersion} ppl={p} onDone={done} /> : p.hoRemarks && <Card><CardHeader title="Remarks HO" /><p className="whitespace-pre-line">{p.hoRemarks}</p></Card>}
      </div>
    </div>
    {decision && <DecisionDialog id={id} decision={decision} onClose={() => setDecision(null)} onDone={done} />}
    {dialog === 'cancel' && <FormDialog title="Cancel this PPL" description="This cannot be undone." schema={cancelSchema} fields={[{ name: 'reason', label: 'Reason', type: 'textarea' }]} values={{ reason: '' }} saveLabel="Cancel PPL" onClose={() => setDialog(null)} onSave={async (v) => { await api.post(`/ppl/${id}/cancel`, v); await done(); }} />}
    {dialog === 'delete' && <ConfirmDialog title="Delete this draft?" text={p.pplNumber} action="Delete" destructive onClose={() => setDialog(null)} onConfirm={async () => { await api.del(`/ppl/${id}`); router.replace('/ppl'); void qc.invalidateQueries({ queryKey: ['ppl', 'list'] }); }} />}
    {step && people && <FormDialog title={`Reassign: ${step.name}`} schema={z.object({ userId: z.uuid('Choose a person') })} fields={[{ name: 'userId', label: 'New approver', type: 'select', options: [{ value: '', label: 'Choose...' }, ...people.filter((u) => u.id !== p.requester.id).map((u) => ({ value: u.id, label: `${u.fullName} (${u.roles.join(', ') || 'no role'})` }))] }]} values={{ userId: '' }} onClose={() => setStep(null)} onSave={async (v) => { await api.patch(`/ppl/steps/${step.id}/approver`, v); await done(); }} />}
  </>);
}
