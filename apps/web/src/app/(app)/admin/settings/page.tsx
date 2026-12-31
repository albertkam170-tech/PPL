'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { settingsSchema, type Settings } from '@ppl/shared';
import { Message } from '@/components/form-dialog';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';
import { api } from '@/lib/api';
function Form({ s }: { s: Settings }) {
  const qc = useQueryClient(); const f = useForm({ resolver: zodResolver(settingsSchema), defaultValues: s }); const e = f.formState.errors;
  const num = (n: 'vatRate' | 'maxFileSizeMb' | 'reminderIntervalHours', label: string, hint: string, step = 1) => <div><Label htmlFor={n}>{label}</Label><Input id={n} type="number" step={step} {...f.register(n, { valueAsNumber: true })} /><p className="text-xs text-muted-foreground">{hint}</p><Message>{e[n]?.message}</Message></div>;
  return <Card className="max-w-lg"><form noValidate className="space-y-4" onSubmit={f.handleSubmit(async (v) => { try { await api.put('/settings', v); toast.success('Saved'); await qc.invalidateQueries({ queryKey: ['settings'] }); } catch (x) { toast.error((x as Error).message); } })}>
    {num('vatRate', 'VAT rate', '0.11 means 11%. Applied when a PPL is submitted; submitted requests keep their rate.', 0.001)}{num('maxFileSizeMb', 'Largest file (MB)', 'Per uploaded document')}
    <label className="flex items-center gap-2"><input type="checkbox" className="size-4" {...f.register('emailEnabled')} />Send e-mail notifications</label><label className="flex items-center gap-2"><input type="checkbox" className="size-4" {...f.register('reminderEnabled')} />Remind approvers</label>{num('reminderIntervalHours', 'Remind every (hours)', 'While a step waits for a decision')}<Button type="submit" disabled={f.formState.isSubmitting}>Save</Button></form></Card>;
}
export default function SettingsPage() { const { data } = useQuery({ queryKey: ['settings'], queryFn: () => api.get<Settings>('/settings'), refetchOnWindowFocus: false }); return <><h1 className="mb-4">Settings</h1>{data ? <Form key={JSON.stringify(data)} s={data} /> : 'Loading...'}</>; }
