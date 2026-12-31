'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { ATTACHMENT_CATEGORIES, FIELD_SEMANTICS, FIELD_TYPES, pplTypeSchema, templateSchema, type AttachmentCategory, type FieldSection, type FormField, type SectionConfig } from '@ppl/shared';
import { ConfirmDialog, FormDialog } from '@/components/form-dialog';
import { TypePicker, useTypes } from '@/components/type-picker';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { Input, Label, NativeSelect, Textarea } from '@/components/ui/input';
import { api, ApiError } from '@/lib/api';
import type { Template } from '@/lib/types';
import { dateTime } from '@/lib/utils';

type F = { key: string; label: string; section: FieldSection; type: FormField['type']; required: boolean; options: string; formula: string; format: string; semantic: string; helpText: string; min: string; max: string };
type Sec = Omit<SectionConfig, 'minRows'> & { on: boolean; minRows: number };
interface V { name: string; DETAIL: Sec; SCHEDULE: Sec; required: Partial<Record<string, boolean>>; claimTerms: string; fields: F[] }
const SECTIONS: [FieldSection, string][] = [['HEADER', 'Header fields'], ['DETAIL', 'Line fields'], ['SCHEDULE', 'Schedule fields']];
const USE: Record<string, string> = { NONE: 'No', AMOUNT: 'Budget amount (excl. VAT)', MONTHLY_COST: 'Monthly cost (for the cost ratio)', TARGET_SALES: 'Target sales', AVG_SALES: 'Average sales' };
const sec = (s?: SectionConfig | null): Sec => ({ on: !!s, title: s?.title ?? '', city: s?.city ?? 'optional', outlet: s?.outlet ?? 'required', brand: s?.brand ?? 'required', minRows: s?.minRows ?? 1 });
const toForm = (t?: Template): V => ({ name: t?.name ?? '', DETAIL: sec(t?.sections.DETAIL), SCHEDULE: sec(t?.sections.SCHEDULE), required: Object.fromEntries((t?.requiredAttachments ?? []).map((r) => [r.category, true])), claimTerms: (t?.claimTerms ?? []).join('\n'),
  fields: (t?.fields ?? []).map((f) => ({ key: f.key, label: f.label, section: f.section, type: f.type, required: f.required, options: (f.options ?? []).join('\n'), formula: f.formula ?? '', format: f.format ?? 'NUMBER', semantic: f.semantic ?? 'NONE', helpText: f.helpText ?? '', min: f.min === null || f.min === undefined ? '' : String(f.min), max: f.max === null || f.max === undefined ? '' : String(f.max) })) });
const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);
function Builder({ typeId, template, onDone }: { typeId: string; template?: Template; onDone: () => Promise<unknown> }) {
  const f = useForm<V>({ defaultValues: toForm(template) }); const list = useFieldArray({ control: f.control, name: 'fields', keyName: 'rowId' });
  const [errs, setErrs] = useState<{ path: string; message: string }[]>([]);
  const w = f.watch();
  const swap = (i: number, d: number) => { for (let j = i + d; j >= 0 && j < w.fields.length; j += d) if (w.fields[j]!.section === w.fields[i]!.section) { list.swap(i, j); return; } };
  const save = f.handleSubmit(async (v) => {
    const s = (x: Sec) => (x.on ? { title: x.title, city: x.city, outlet: x.outlet, brand: x.brand, minRows: Number(x.minRows) } : null);
    const body = { name: v.name, sections: { DETAIL: s(v.DETAIL), SCHEDULE: s(v.SCHEDULE) }, requiredAttachments: Object.keys(v.required).filter((k) => v.required[k]).map((category) => ({ category, min: template?.requiredAttachments.find((r) => r.category === category)?.min ?? 1 })), claimTerms: lines(v.claimTerms),
      fields: v.fields.map((x) => ({ ...x, options: x.type === 'SELECT' ? lines(x.options) : null, formula: x.type === 'FORMULA' ? x.formula : null, format: x.type === 'FORMULA' ? x.format : null, min: x.min === '' ? null : Number(x.min), max: x.max === '' ? null : Number(x.max) })) };
    const r = templateSchema.safeParse(body);
    if (!r.success) { setErrs(r.error.issues.map((i) => ({ path: i.path[0] === 'fields' && typeof i.path[1] === 'number' ? `${v.fields[i.path[1]]?.label || 'New field'}: ${String(i.path[2])}` : i.path.join('.'), message: i.message }))); return; }
    try { await api.put(`/ppl-types/${typeId}/templates/draft`, r.data); setErrs([]); toast.success('Draft saved. Publish it to use it for new requests.'); await onDone(); } catch (e) { if (e instanceof ApiError && e.errors.length) setErrs(e.errors); else toast.error((e as Error).message); }
  });
  const mode = ['required', 'optional', 'hidden'];
  return (<form className="space-y-4" onSubmit={save} noValidate>
    <Card><CardHeader title="Form" /><div className="space-y-3"><div><Label htmlFor="tn">Name</Label><Input id="tn" {...f.register('name')} /></div>
      {(['DETAIL', 'SCHEDULE'] as const).map((s) => <fieldset key={s} className="rounded-md border p-3"><label className="flex items-center gap-2 font-medium"><input type="checkbox" className="size-4" {...f.register(`${s}.on`)} />{s === 'DETAIL' ? 'Request lines' : 'Schedule lines (do not count in the budget)'}</label>{w[s].on && <div className="mt-2 grid gap-2 sm:grid-cols-5"><div><Label htmlFor={`${s}t`}>Title</Label><Input id={`${s}t`} {...f.register(`${s}.title`)} /></div>{(['outlet', 'brand', 'city'] as const).map((c) => <div key={c}><Label htmlFor={s + c}>{c[0]!.toUpperCase() + c.slice(1)}</Label><NativeSelect id={s + c} {...f.register(`${s}.${c}`)}>{mode.map((m) => <option key={m}>{m}</option>)}</NativeSelect></div>)}<div><Label htmlFor={`${s}m`}>Minimum lines</Label><Input id={`${s}m`} type="number" min={0} {...f.register(`${s}.minRows`)} /></div></div>}</fieldset>)}
      <fieldset><legend className="text-xs font-medium">Required documents</legend><div className="mt-1 flex flex-wrap gap-x-5 gap-y-1">{(Object.keys(ATTACHMENT_CATEGORIES) as AttachmentCategory[]).filter((c) => c !== 'approval-document').map((c) => <label key={c} className="flex items-center gap-1.5"><input type="checkbox" className="size-4" {...f.register(`required.${c}`)} />{ATTACHMENT_CATEGORIES[c]}</label>)}</div></fieldset>
      <div><Label htmlFor="ct">Mekanisme klaim (one per line)</Label><Textarea id="ct" rows={4} {...f.register('claimTerms')} /></div></div></Card>
    {SECTIONS.filter(([s]) => s === 'HEADER' || w[s].on).map(([s, title]) => <Card key={s}><CardHeader title={title} hint="Formulas use field keys, + - * / ( ), AVG, SUM, MIN, MAX, ROUND, and VAT for the VAT rate."><Button variant="outline" size="sm" onClick={() => list.append({ key: '', label: '', section: s, type: 'TEXT', required: false, options: '', formula: '', format: 'NUMBER', semantic: 'NONE', helpText: '', min: '', max: '' })}><Plus />Add field</Button></CardHeader>
      <div className="space-y-2">{list.fields.map((row, i) => { const x = w.fields[i]; if (!x || x.section !== s) return null; const n = (k: string) => `f${i}${k}`; const numeric = ['NUMBER', 'CURRENCY', 'PERCENT'].includes(x.type); return <div key={row.rowId} className="grid items-end gap-2 rounded-md border p-3 sm:grid-cols-12">
        <div className="sm:col-span-4"><Label htmlFor={n('l')}>Label</Label><Input id={n('l')} {...f.register(`fields.${i}.label`)} /></div><div className="sm:col-span-2"><Label htmlFor={n('k')}>Key</Label><Input id={n('k')} {...f.register(`fields.${i}.key`)} /></div>
        <div className="sm:col-span-2"><Label htmlFor={n('t')}>Type</Label><NativeSelect id={n('t')} {...f.register(`fields.${i}.type`)}>{FIELD_TYPES.map((t) => <option key={t}>{t}</option>)}</NativeSelect></div>
        <div className="sm:col-span-2">{s !== 'SCHEDULE' && ['NUMBER', 'CURRENCY', 'FORMULA'].includes(x.type) && <><Label htmlFor={n('s')}>Feeds totals</Label><NativeSelect id={n('s')} {...f.register(`fields.${i}.semantic`)}>{FIELD_SEMANTICS.map((t) => <option key={t} value={t}>{USE[t]}</option>)}</NativeSelect></>}</div>
        <div className="flex items-center justify-end gap-1 sm:col-span-2">{x.type !== 'FORMULA' && <label className="mr-auto flex items-center gap-1 text-xs"><input type="checkbox" className="size-4" {...f.register(`fields.${i}.required`)} />Required</label>}<Button variant="ghost" size="icon" aria-label="Move up" onClick={() => swap(i, -1)}><ArrowUp /></Button><Button variant="ghost" size="icon" aria-label="Move down" onClick={() => swap(i, 1)}><ArrowDown /></Button><Button variant="ghost" size="icon" aria-label={`Remove ${x.label || 'field'}`} onClick={() => list.remove(i)}><Trash2 /></Button></div>
        {x.type === 'FORMULA' && <><div className="sm:col-span-6"><Label htmlFor={n('f')}>Formula</Label><Input id={n('f')} className="font-mono" {...f.register(`fields.${i}.formula`)} /></div><div className="sm:col-span-2"><Label htmlFor={n('o')}>Shown as</Label><NativeSelect id={n('o')} {...f.register(`fields.${i}.format`)}>{['NUMBER', 'CURRENCY', 'PERCENT'].map((t) => <option key={t}>{t}</option>)}</NativeSelect></div></>}
        {x.type === 'SELECT' && <div className="sm:col-span-4"><Label htmlFor={n('p')}>Options (one per line)</Label><Textarea id={n('p')} rows={2} {...f.register(`fields.${i}.options`)} /></div>}
        {numeric && <><div className="sm:col-span-2"><Label htmlFor={n('a')}>Minimum</Label><Input id={n('a')} type="number" step="any" {...f.register(`fields.${i}.min`)} /></div><div className="sm:col-span-2"><Label htmlFor={n('b')}>Maximum</Label><Input id={n('b')} type="number" step="any" {...f.register(`fields.${i}.max`)} /></div></>}
        <div className="sm:col-span-4"><Label htmlFor={n('h')}>Help text</Label><Input id={n('h')} {...f.register(`fields.${i}.helpText`)} /></div>
      </div>; })}</div></Card>)}
    {!!errs.length && <div role="alert" className="rounded-md border border-destructive bg-card p-3 text-destructive"><ul className="list-disc pl-5">{errs.map((e, i) => <li key={i}>{e.path}: {e.message}</li>)}</ul></div>}
    <div className="flex justify-end"><Button type="submit" disabled={f.formState.isSubmitting}>Save draft</Button></div>
  </form>);
}
export default function FormsPage() {
  const qc = useQueryClient(); const [typeId, setTypeId] = useState(''); const [dialog, setDialog] = useState<'new' | 'edit' | 'publish' | null>(null); const types = useTypes(); const type = types?.find((t) => t.id === typeId);
  const { data } = useQuery({ queryKey: ['templates', typeId], enabled: !!typeId, refetchOnWindowFocus: false, queryFn: () => api.get<Template[]>(`/ppl-types/${typeId}/templates`) });
  const latest = data?.[0]; const draft = latest?.status === 'DRAFT' ? latest : null;
  const done = () => Promise.all([qc.invalidateQueries({ queryKey: ['templates'] }), qc.invalidateQueries({ queryKey: ['form'] }), qc.invalidateQueries({ queryKey: ['types'] })]);
  return (<>
    <div className="mb-4 flex flex-wrap items-center gap-2"><h1 className="mr-auto">Form builder</h1><TypePicker value={typeId} onChange={setTypeId} /><Button variant="outline" onClick={() => setDialog('edit')} disabled={!type}>Type settings</Button><Button variant="outline" onClick={() => setDialog('new')}><Plus />Add type</Button>{draft && <Button onClick={() => setDialog('publish')}>Publish version {draft.version}</Button>}</div>
    {data && <><div className="mb-4 flex flex-wrap gap-3 text-xs">{data.map((t) => <span key={t.id} className="flex items-center gap-1.5">Version {t.version} <StatusBadge value={t.status} />{t.publishedAt && dateTime(t.publishedAt)}</span>)}</div><Builder key={`${typeId}-${latest?.id}`} typeId={typeId} template={latest} onDone={done} /></>}
    {dialog === 'publish' && draft && <ConfirmDialog title={`Publish version ${draft.version}?`} text="New requests use this form from now on. Existing requests keep the version they started with. Save your changes first." action="Publish" onClose={() => setDialog(null)} onConfirm={async () => { await api.post(`/templates/${draft.id}/publish`); toast.success('Published'); await done(); }} />}
    {(dialog === 'new' || (dialog === 'edit' && type)) && <FormDialog title={dialog === 'new' ? 'Add PPL type' : 'PPL type'} schema={pplTypeSchema} values={dialog === 'edit' ? { ...type, description: type!.description ?? '' } : { code: '', numberCode: '', name: '', description: '', vatApplicable: false, isActive: true }} fields={[{ name: 'name', label: 'Name' }, { name: 'code', label: 'Code', hint: 'Used as the folder name in S3, e.g. RAFAKSI' }, { name: 'numberCode', label: 'Number code', hint: 'Used in the PPL number, e.g. RAF in ORE-RAF-000001' }, { name: 'description', label: 'Description', type: 'textarea' }, { name: 'vatApplicable', label: 'Add VAT to the cost', type: 'checkbox' }, { name: 'isActive', label: 'Active', type: 'checkbox' }]} onClose={() => setDialog(null)} onSave={async (v) => { const r = await (dialog === 'edit' ? api.put<{ id: string }>(`/ppl-types/${typeId}`, v) : api.post<{ id: string }>('/ppl-types', v)); await done(); setTypeId(r.id); }} />}
  </>);
}
