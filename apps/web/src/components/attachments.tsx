'use client';
import { useQueryClient } from '@tanstack/react-query';
import { Download, Eye, Lock, RefreshCw, Trash2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { ATTACHMENT_CATEGORIES, FILE_TYPES, type AttachmentCategory } from '@ppl/shared';
import { api } from '@/lib/api';
import type { Attachment, FullPpl } from '@/lib/types';
import { uploadFile } from '@/lib/upload';
import { dateTime, fileSize } from '@/lib/utils';
import { ConfirmDialog } from './form-dialog';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardHeader } from './ui/card';
import { Dialog } from './ui/dialog';
import { NativeSelect } from './ui/input';

export function Attachments({ ppl, maxMb }: { ppl: FullPpl; maxMb: number }) {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const target = useRef<Attachment | null>(null);
  const [category, setCategory] = useState<AttachmentCategory>(ppl.template.requiredAttachments[0]?.category ?? (ppl.can.attachCategories.includes('proposal') ? 'proposal' : ppl.can.attachCategories[0] ?? 'proposal'));
  const [busy, setBusy] = useState<{ name: string; p: number } | null>(null);
  const [preview, setPreview] = useState<{ url: string; mimeType: string; filename: string } | null>(null);
  const [removing, setRemoving] = useState<Attachment | null>(null);
  const reload = () => qc.invalidateQueries({ queryKey: ['ppl', ppl.id] });
  const pick = (a: Attachment | null) => { target.current = a; if (input.current) { input.current.multiple = !a; input.current.click(); } };
  const send = async (files: File[]) => {
    for (const file of files) {
      if (file.size > maxMb * 1024 * 1024) { toast.error(`${file.name} is larger than ${maxMb} MB`); continue; }
      setBusy({ name: file.name, p: 0 });
      try { await uploadFile({ pplId: ppl.id, category: target.current?.category ?? category, file, replacesAttachmentId: target.current?.id, onProgress: (p) => setBusy({ name: file.name, p }) }); toast.success(`${file.name} uploaded`); }
      catch (e) { toast.error(`${file.name}: ${(e as Error).message}`); }
    }
    setBusy(null); target.current = null; void reload();
  };
  const open = async (a: Attachment, inline: boolean) => {
    try {
      const r = await api.get<{ url: string; inline: boolean; mimeType: string; filename: string }>(`/files/attachments/${a.id}/url?inline=${inline}`);
      if (r.inline) setPreview(r); else window.location.assign(r.url);
    } catch (e) { toast.error((e as Error).message); }
  };
  const canChange = (a: Attachment) => a.isCurrent && !a.lockedAt && ppl.can.attachCategories.includes(a.category);
  return (
    <Card>
      <CardHeader title="Documents" hint={`JPG, PNG, WEBP, PDF, Excel or Word, up to ${maxMb} MB. Every file is scanned for malware.`}>
        {!!ppl.can.attachCategories.length && <><NativeSelect aria-label="Document category" className="w-64" value={category} onChange={(e) => setCategory(e.target.value as AttachmentCategory)}>{ppl.can.attachCategories.map((c) => <option key={c} value={c}>{ATTACHMENT_CATEGORIES[c]}{ppl.template.requiredAttachments.some((r) => r.category === c) ? ' (required)' : ''}</option>)}</NativeSelect><Button size="default" disabled={!!busy} onClick={() => pick(null)}><Upload />Upload</Button></>}
      </CardHeader>
      <input ref={input} type="file" hidden data-testid="file" accept={Object.keys(FILE_TYPES).map((e) => `.${e}`).join(',')} onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) void send(f); }} />
      {busy && <div role="status" className="mb-3 text-xs">{busy.p < 99 ? `Uploading ${busy.name}: ${busy.p}%` : `Checking ${busy.name}...`}<div className="mt-1 h-1.5 rounded bg-muted"><div className="h-full rounded bg-primary transition-all" style={{ width: `${busy.p}%` }} /></div></div>}
      {!ppl.attachments.length && <p className="text-muted-foreground">No documents yet.</p>}
      <ul className="divide-y">
        {ppl.attachments.map((a) => (
          <li key={a.id} className={`flex flex-wrap items-center gap-x-3 gap-y-1 py-2 ${a.isCurrent ? '' : 'pl-6 opacity-70'}`}>
            <div className="min-w-0 flex-1"><div className="truncate font-medium">{a.file.originalFilename}</div><div className="text-xs text-muted-foreground">{ATTACHMENT_CATEGORIES[a.category]} - version {a.version}{a.isCurrent ? '' : ' (earlier)'} - {fileSize(a.file.sizeBytes)} - {a.category === 'approval-document' ? 'System' : a.file.uploader.fullName}, {dateTime(a.file.uploadedAt)}</div></div>
            {a.lockedAt && <Badge><Lock className="size-3" />Final</Badge>}
            {a.file.scanStatus !== 'CLEAN' && <Badge tone={a.file.scanStatus === 'PENDING' ? 'warn' : 'bad'}>{a.file.scanStatus === 'PENDING' ? 'Malware scan running' : 'Scan failed'}</Badge>}
            <div className="flex">
              {/^(image\/|application\/pdf)/.test(a.file.mimeType) && <Button variant="ghost" size="icon" title="Preview" aria-label={`Preview ${a.file.originalFilename}`} onClick={() => open(a, true)}><Eye /></Button>}
              <Button variant="ghost" size="icon" title="Download" aria-label={`Download ${a.file.originalFilename}`} onClick={() => open(a, false)}><Download /></Button>
              {canChange(a) && <><Button variant="ghost" size="icon" title="Upload a new version" aria-label={`New version of ${a.file.originalFilename}`} disabled={!!busy} onClick={() => pick(a)}><RefreshCw /></Button><Button variant="ghost" size="icon" title="Delete" aria-label={`Delete ${a.file.originalFilename}`} onClick={() => setRemoving(a)}><Trash2 /></Button></>}
            </div>
          </li>))}
      </ul>
      {preview && <Dialog open wide onClose={() => setPreview(null)} title={preview.filename}>{preview.mimeType.startsWith('image/') ? <img src={preview.url} alt={preview.filename} className="mx-auto max-h-[70vh]" /> : <iframe src={preview.url} title={preview.filename} className="h-[70vh] w-full border-0" />}</Dialog>}
      {removing && <ConfirmDialog title="Delete this document?" text={removing.file.originalFilename} action="Delete" destructive onClose={() => setRemoving(null)} onConfirm={async () => { await api.del(`/files/attachments/${removing.id}`); await reload(); }} />}
    </Card>
  );
}
