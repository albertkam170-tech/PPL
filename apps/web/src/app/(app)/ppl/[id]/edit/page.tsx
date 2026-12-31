'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Send } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import type { Settings } from '@ppl/shared';
import { Attachments } from '@/components/attachments';
import { PplForm } from '@/components/ppl-form';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { api, ApiError } from '@/lib/api';
import type { FullPpl } from '@/lib/types';
export default function EditPpl() {
  const { id } = useParams<{ id: string }>(); const router = useRouter(); const qc = useQueryClient(); const [busy, setBusy] = useState(false);
  const { data: ppl, error } = useQuery({ queryKey: ['ppl', id], queryFn: () => api.get<FullPpl>(`/ppl/${id}`), refetchOnWindowFocus: false });
  const { data: settings } = useQuery({ queryKey: ['settings'], queryFn: () => api.get<Settings>('/settings') });
  if (error) return <p className="text-destructive">{(error as Error).message}</p>;
  if (!ppl || !settings) return <p>Loading...</p>;
  if (!ppl.can.edit) return <p>This PPL can no longer be changed. <Link className="text-primary underline" href={`/ppl/${id}`}>Open it</Link></p>;
  const asked = ppl.status === 'REVISION_REQUIRED' ? ppl.instances[0]?.steps.flatMap((s) => s.approvals).find((a) => a.decision === 'REVISION') : null;
  return (<>
    <div className="mb-4 flex items-center gap-3"><h1>{ppl.pplNumber}</h1><StatusBadge value={ppl.status} /><span className="text-muted-foreground">{ppl.pplType.name}</span></div>
    {asked && <div className="mb-4 rounded-md border border-[#e5c35a] bg-[#fdf6e3] p-3"><b>{asked.approver.fullName} asked for a revision:</b> {asked.comment}</div>}
    <PplForm key={ppl.id} template={ppl.template} ppl={ppl} vatRate={settings.vatRate}>
      {({ save, showErrors }) => (<>
        <Attachments ppl={ppl} maxMb={settings.maxFileSizeMb} />
        <div className="flex justify-end"><Button disabled={busy} onClick={async () => {
          setBusy(true);
          if (await save()) try { await api.post(`/ppl/${id}/submit`); toast.success(`${ppl.pplNumber} submitted for approval`); await qc.invalidateQueries({ queryKey: ['ppl'] }); router.push(`/ppl/${id}`); } catch (e) { if (e instanceof ApiError && e.errors.length) showErrors(e); else toast.error((e as Error).message); }
          setBusy(false);
        }}><Send />Submit for approval</Button></div>
      </>)}
    </PplForm>
  </>);
}
