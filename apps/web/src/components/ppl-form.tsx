'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Plus, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useState } from 'react';
import { Controller, useFieldArray, useForm, useWatch, type Control, type FieldErrors, type UseFormReturn } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { computeRow, computeTotals, fieldsSchema, pplUpdateSchema, type FormField, type SectionConfig } from '@ppl/shared';
import { api, ApiError, query } from '@/lib/api';
import type { Brand, FullPpl, Outlet, Page, PplRow, TaxObject, Template } from '@/lib/types';
import { cn, percent, rupiah, show } from '@/lib/utils';
import { Message } from './form-dialog';
import { Button } from './ui/button';
import { Card, CardHeader } from './ui/card';
import { Input, Label, NativeSelect, Textarea } from './ui/input';

type Section = 'DETAIL' | 'SCHEDULE';
interface LineValue { section: Section; cityId: string; outletId: string; outletName: string; brandId: string; data: Record<string, unknown> }
interface Values { title: string; cityId: string; background: string; purpose: string; notes: string; periodStart: string; periodEnd: string; taxObjectId: string; previousPplId: string; headerData: Record<string, unknown>; lines: LineValue[]; lockVersion: number }
type City = { id: string; name: string; regionId: string; region: { name: string } };
const byKey = (fields: FormField[], s: string) => fields.filter((f) => f.section === s);
const blank = (fields: FormField[]) => Object.fromEntries(fields.filter((f) => f.type !== 'FORMULA').map((f) => [f.key, f.type === 'BOOLEAN' ? false : '']));
const fill = (fields: FormField[], v: Record<string, unknown>) => Object.fromEntries(fields.filter((f) => f.type !== 'FORMULA').map((f) => [f.key, v[f.key] ?? (f.type === 'BOOLEAN' ? false : '')]));
const errorAt = (errors: FieldErrors, path: string): string | undefined => { let e: any = errors; for (const p of path.split('.')) e = e?.[p]; return e?.message; };

function Field({ label, required, hint, error, wide, children }: { label: string; required?: boolean; hint?: string | null; error?: string; wide?: boolean; children: (p: { id: string; 'aria-invalid': boolean }) => React.ReactNode }) {
  const id = useId();
  return <div className={cn('space-y-1', wide && 'sm:col-span-2 lg:col-span-3')}><Label htmlFor={id}>{label}{required && <span className="text-destructive"> *</span>}</Label>{children({ id, 'aria-invalid': !!error })}{hint && <p className="text-xs text-muted-foreground">{hint}</p>}<Message>{error}</Message></div>;
}
/** Shows 1.250.000 while the stored value stays a number. */
function MoneyInput({ value, onChange, ...p }: { value: unknown; onChange: (v: number | '') => void; id: string; 'aria-invalid': boolean }) {
  const text = value === '' || value === null || value === undefined ? '' : new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(Number(value));
  return <div className="relative"><span className="absolute left-3 top-2 text-muted-foreground">Rp</span><Input {...p} inputMode="numeric" className="pl-9 text-right tabular-nums" value={text} onChange={(e) => { const d = e.target.value.replace(/\D/g, '').slice(0, 15); onChange(d ? Number(d) : ''); }} /></div>;
}
function DynamicField({ f, path, form }: { f: FormField; path: string; form: UseFormReturn<Values> }) {
  const name = `${path}.${f.key}` as never;
  return (
    <Field label={f.label} required={f.required} hint={f.helpText} error={errorAt(form.formState.errors, name)} wide={f.type === 'TEXTAREA' && f.section === 'HEADER'}>
      {(p) => <Controller name={name} control={form.control} render={({ field }) => {
        const c = { ...p, ...field, value: (field.value ?? '') as string };
        switch (f.type) {
          case 'TEXTAREA': return <Textarea {...c} rows={2} />;
          case 'SELECT': return <NativeSelect {...c}><option value="">Choose...</option>{f.options?.map((o) => <option key={o}>{o}</option>)}</NativeSelect>;
          case 'BOOLEAN': return <input type="checkbox" className="block size-4" {...p} checked={!!field.value} onChange={(e) => field.onChange(e.target.checked)} />;
          case 'CURRENCY': return <MoneyInput {...p} value={field.value} onChange={field.onChange} />;
          case 'NUMBER': case 'PERCENT': return <Input {...c} type="number" step="any" min={f.min ?? undefined} max={f.max ?? undefined} className="text-right" />;
          case 'DATE': return <Input {...c} type="date" />;
          case 'MONTH': return <Input {...c} type="month" placeholder="YYYY-MM" />;
          default: return <Input {...c} type={f.type === 'URL' ? 'url' : 'text'} />;
        }
      }} />}
    </Field>
  );
}
function OutletPicker({ i, form, regionId, required }: { i: number; form: UseFormReturn<Values>; regionId?: string; required: boolean }) {
  const [open, setOpen] = useState(false);
  const [name, outletId] = useWatch({ control: form.control, name: [`lines.${i}.outletName`, `lines.${i}.outletId`] });
  const { data } = useQuery({ queryKey: ['outlets', name, regionId], enabled: open, queryFn: () => api.get<Page<Outlet>>(`/master/outlets${query({ search: outletId ? '' : name, regionId, active: true, pageSize: 8 })}`) });
  return (
    <Field label="Outlet" required={required} hint={outletId ? 'From the outlet master' : 'Search the master, or type the name of a new outlet'} error={errorAt(form.formState.errors, `lines.${i}.outletName`) ?? errorAt(form.formState.errors, `lines.${i}.outletId`)}>
      {(p) => <div className="relative" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
        <Input {...p} autoComplete="off" value={name} onFocus={() => setOpen(true)} onChange={(e) => { form.setValue(`lines.${i}.outletName`, e.target.value, { shouldDirty: true }); form.setValue(`lines.${i}.outletId`, ''); setOpen(true); }} />
        {open && !!data?.items.length && <ul className="absolute z-10 mt-1 max-h-60 w-full overflow-auto rounded-md border bg-card shadow-md">{data.items.map((o) => <li key={o.id}><button type="button" className="w-full px-3 py-1.5 text-left hover:bg-muted focus:bg-muted" onClick={() => { form.setValue(`lines.${i}.outletId`, o.id, { shouldDirty: true }); form.setValue(`lines.${i}.outletName`, o.name); setOpen(false); }}>{o.name}<span className="block text-xs text-muted-foreground">{o.code} - {o.city.name}</span></button></li>)}</ul>}
      </div>}
    </Field>
  );
}
function Calculated({ control, i, fields, vat }: { control: Control<Values>; i: number; fields: FormField[]; vat: number }) {
  const data = useWatch({ control, name: `lines.${i}.data` });
  const calc = computeRow(fields, data ?? {}, { VAT: vat });
  const fs = fields.filter((f) => f.type === 'FORMULA');
  return fs.length ? <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-2 rounded-md bg-muted px-3 py-2">{fs.map((f) => <div key={f.key}><dt className="text-xs text-muted-foreground">{f.label}</dt><dd className="font-medium tabular-nums">{show(f, calc[f.key])}</dd></div>)}</dl> : null;
}
function Totals({ control, fields, vat }: { control: Control<Values>; fields: FormField[]; vat: number }) {
  const [header, lines] = useWatch({ control, name: ['headerData', 'lines'] });
  const t = computeTotals(fields, header ?? {}, (lines ?? []).filter((l) => l.section === 'DETAIL').map((l) => l.data ?? {}), vat);
  const items: [string, string][] = [['Cost (excl. VAT)', rupiah(t.amount)], ...(vat ? [['VAT', rupiah(t.vat)] as [string, string]] : []), ['Total', rupiah(t.total)], ['Target sales', rupiah(t.targetSales)], ['Cost ratio', percent(t.costRatio)]];
  return <dl className="flex flex-wrap gap-x-6 gap-y-1">{items.map(([k, v]) => <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="font-semibold tabular-nums">{v}</dd></div>)}</dl>;
}

export function PplForm({ template, ppl, vatRate, children }: { template: Template; ppl?: FullPpl; vatRate: number; children?: (o: { save: () => Promise<boolean>; showErrors: (e: ApiError) => void }) => React.ReactNode }) {
  const router = useRouter(); const qc = useQueryClient();
  const type = ppl?.pplType ?? template.pplType!;
  const vat = type.vatApplicable ? vatRate : 0;
  const { fields, sections } = template;
  const header = byKey(fields, 'HEADER');
  const { data: cities } = useQuery({ queryKey: ['my-cities'], queryFn: () => api.get<City[]>('/ppl/my-cities') });
  const { data: brands } = useQuery({ queryKey: ['brands'], queryFn: () => api.get<Brand[]>('/master/brands') });
  const { data: tax } = useQuery({ queryKey: ['tax'], queryFn: () => api.get<TaxObject[]>('/master/tax-objects') });
  const { data: earlier } = useQuery({ queryKey: ['ppl', 'renewable', type.id], queryFn: () => api.get<Page<PplRow>>(`/ppl${query({ pplTypeId: type.id, status: 'APPROVED', pageSize: 100 })}`) });

  const newLine = (section: Section): LineValue => ({ section, cityId: '', outletId: '', outletName: '', brandId: '', data: blank(byKey(fields, section)) });
  const schema = useMemo(() => pplUpdateSchema.superRefine((v, ctx) => {
    const check = (section: string, data: unknown, at: (string | number)[]) => { const r = fieldsSchema(fields.filter((f) => f.section === section), 'draft').safeParse(data); if (!r.success) for (const i of r.error.issues) ctx.addIssue({ code: 'custom', message: i.message, path: [...at, ...(i.path as string[])] }); };
    check('HEADER', v.headerData, ['headerData']);
    v.lines.forEach((l, i) => check(l.section, l.data, ['lines', i, 'data']));
  }), [fields]);
  const form = useForm<Values>({ defaultValues: ppl ? {
    title: ppl.title, cityId: ppl.cityId, background: ppl.background ?? '', purpose: ppl.purpose ?? '', notes: ppl.notes ?? '', periodStart: ppl.periodStart?.slice(0, 10) ?? '', periodEnd: ppl.periodEnd?.slice(0, 10) ?? '', taxObjectId: ppl.taxObjectId ?? '', previousPplId: ppl.previousPplId ?? '', lockVersion: ppl.lockVersion,
    headerData: fill(header, ppl.headerData), lines: ppl.details.map((l) => ({ section: l.section, cityId: l.cityId ?? '', outletId: l.outletId ?? '', outletName: l.outletName ?? '', brandId: l.brandId ?? '', data: fill(byKey(fields, l.section), l.data) })),
  } : { title: '', cityId: '', background: '', purpose: '', notes: '', periodStart: '', periodEnd: '', taxObjectId: '', previousPplId: '', lockVersion: 0, headerData: blank(header), lines: sections.DETAIL ? [newLine('DETAIL')] : [] } });
  const { errors, isSubmitting } = form.formState;
  // A message disappears as soon as its field is changed.
  useEffect(() => { const s = form.watch((_, { name }) => { if (name) form.clearErrors(name); }); return () => s.unsubscribe(); }, [form]);
  const lines = useFieldArray({ control: form.control, name: 'lines' });
  const cityId = useWatch({ control: form.control, name: 'cityId' });
  const regionId = cities?.find((c) => c.id === cityId)?.regionId;

  const put = (list: { path: string; message: string }[]) => {
    list.forEach((e) => form.setError(e.path as never, { message: e.message }));
    const other = list.find((e) => e.path === 'lines' || e.path === 'attachments');
    toast.error(other?.message ?? `Please check ${list.length} field(s)`);
    requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
  };
  const save = async (): Promise<boolean> => {
    // Details come first, as on the server, so that error positions match.
    const cur = form.getValues();
    const sorted = [...cur.lines.filter((l) => l.section === 'DETAIL'), ...cur.lines.filter((l) => l.section === 'SCHEDULE')];
    if (sorted.some((l, i) => l !== cur.lines[i])) form.setValue('lines', sorted);
    form.clearErrors();
    const r = schema.safeParse(form.getValues());
    if (!r.success) { put(r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))); return false; }
    try {
      const { lockVersion, ...body } = r.data;
      if (ppl) {
        const s = await api.put<{ lockVersion: number }>(`/ppl/${ppl.id}`, { ...body, lockVersion });
        form.setValue('lockVersion', s.lockVersion);
        void qc.invalidateQueries({ queryKey: ['ppl'], refetchType: 'none' });
      } else {
        const s = await api.post<{ id: string; pplNumber: string }>('/ppl', { ...body, pplTypeId: type.id });
        toast.success(`${s.pplNumber} saved as draft. You can now add attachments and submit.`);
        await qc.invalidateQueries({ queryKey: ['ppl'] });
        router.replace(`/ppl/${s.id}/edit`);
      }
      return true;
    } catch (e) { if (e instanceof ApiError && e.errors.length) put(e.errors); else toast.error((e as Error).message); return false; }
  };
  const text = (n: 'title' | 'background' | 'purpose' | 'notes' | 'periodStart' | 'periodEnd') => form.register(n);

  const section = (s: Section) => {
    const cfg = sections[s] as SectionConfig | null | undefined;
    if (!cfg) return null;
    const fs = byKey(fields, s); let no = 0;
    return (
      <Card key={s}>
        <CardHeader title={cfg.title} hint={cfg.minRows ? `At least ${cfg.minRows} line(s)` : 'Optional'}><Button variant="outline" size="sm" onClick={() => lines.append(newLine(s))}><Plus />Add line</Button></CardHeader>
        <Message>{(errors.lines as { message?: string } | undefined)?.message}</Message>
        <div className="space-y-4">
          {lines.fields.map((l, i) => l.section !== s ? null : (
            <fieldset key={l.id} className="rounded-md border p-4">
              <legend className="sr-only">Line {++no}</legend>
              <div className="mb-2 flex items-center justify-between"><span className="font-medium" aria-hidden>{no}.</span><span className="flex gap-1">
                <Button variant="ghost" size="icon" aria-label={`Copy line ${no}`} onClick={() => lines.insert(i + 1, structuredClone(form.getValues(`lines.${i}`)))}><Copy /></Button>
                <Button variant="ghost" size="icon" aria-label={`Remove line ${no}`} onClick={() => lines.remove(i)}><Trash2 /></Button></span></div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {cfg.outlet !== 'hidden' && <OutletPicker i={i} form={form} regionId={regionId} required={cfg.outlet === 'required'} />}
                {cfg.brand !== 'hidden' && <Field label="Brand" required={cfg.brand === 'required'} error={errorAt(errors, `lines.${i}.brandId`)}>{(p) => <NativeSelect {...p} {...form.register(`lines.${i}.brandId`)}><option value="">Choose...</option>{brands?.filter((b) => b.isActive).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</NativeSelect>}</Field>}
                {cfg.city !== 'hidden' && <Field label="Kota" required={cfg.city === 'required'} hint={cfg.city === 'optional' ? 'Leave empty to use the city of the PPL' : undefined} error={errorAt(errors, `lines.${i}.cityId`)}>{(p) => <NativeSelect {...p} {...form.register(`lines.${i}.cityId`)}><option value="">{cfg.city === 'optional' ? 'Same as the PPL' : 'Choose...'}</option>{cities?.filter((c) => !regionId || c.regionId === regionId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</NativeSelect>}</Field>}
                {fs.filter((f) => f.type !== 'FORMULA').map((f) => <DynamicField key={f.key} f={f} path={`lines.${i}.data`} form={form} />)}
              </div>
              <Calculated control={form.control} i={i} fields={fs} vat={vat} />
            </fieldset>))}
        </div>
      </Card>
    );
  };
  // Lists arrive after the first render; a select needs its options before it can show its value.
  if (!cities || !brands || !tax || !earlier) return <p className="text-muted-foreground">Loading form...</p>;
  if (!cities.length) return <Card>No city is assigned to you as ASM or ASS. Ask the PPL administrator to add you to a PIC area.</Card>;
  return (
    <form noValidate className="space-y-4 pb-20" onSubmit={form.handleSubmit(async () => { if (await save()) if (ppl) toast.success('Draft saved'); })}>
      <Card>
        <CardHeader title="General" />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Perihal" required wide error={errors.title?.message}>{(p) => <Input {...p} {...text('title')} />}</Field>
          <Field label="Kota" required error={errors.cityId?.message} hint="Decides who approves">{(p) => <NativeSelect {...p} {...form.register('cityId')}><option value="">Choose...</option>{cities.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.region.name})</option>)}</NativeSelect>}</Field>
          <Field label="Periode mulai" required error={errors.periodStart?.message}>{(p) => <Input {...p} type="date" {...text('periodStart')} />}</Field>
          <Field label="Periode selesai" required error={errors.periodEnd?.message}>{(p) => <Input {...p} type="date" {...text('periodEnd')} />}</Field>
          <Field label="Latar belakang" required wide error={errors.background?.message}>{(p) => <Textarea {...p} {...text('background')} />}</Field>
          <Field label="Tujuan" required wide error={errors.purpose?.message}>{(p) => <Textarea {...p} {...text('purpose')} />}</Field>
          <Field label="Catatan" wide error={errors.notes?.message}>{(p) => <Textarea {...p} rows={2} {...text('notes')} />}</Field>
          <Field label="Perpanjangan dari PPL" hint="Only for a renewal" error={errors.previousPplId?.message}>{(p) => <NativeSelect {...p} {...form.register('previousPplId')}><option value="">Not a renewal</option>{earlier.items.map((x) => <option key={x.id} value={x.id}>{x.pplNumber} - {x.title}</option>)}</NativeSelect>}</Field>
          <Field label="Objek pajak" error={errors.taxObjectId?.message}>{(p) => <NativeSelect {...p} {...form.register('taxObjectId')}><option value="">Not decided</option>{tax.map((x) => <option key={x.id} value={x.id}>{x.category} - {x.name}</option>)}</NativeSelect>}</Field>
          {header.filter((f) => f.type !== 'FORMULA').map((f) => <DynamicField key={f.key} f={f} path="headerData" form={form} />)}
        </div>
      </Card>
      {section('DETAIL')}{section('SCHEDULE')}
      {children?.({ save, showErrors: (e) => put(e.errors) })}
      <div className="fixed inset-x-0 bottom-0 z-10 border-t bg-card px-4 py-2 lg:left-60"><div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 lg:px-6"><Totals control={form.control} fields={fields} vat={vat} /><Button type="submit" variant={ppl ? 'outline' : 'default'} disabled={isSubmitting}>Save draft</Button></div></div>
    </form>
  );
}
