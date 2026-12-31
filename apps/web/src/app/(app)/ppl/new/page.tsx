'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { Settings } from '@ppl/shared';
import { PplForm } from '@/components/ppl-form';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import type { PplType, Template } from '@/lib/types';
export default function NewPpl() {
  const [type, setType] = useState<PplType | null>(null);
  const { data: types } = useQuery({ queryKey: ['types'], queryFn: () => api.get<PplType[]>('/ppl-types') });
  const { data: settings } = useQuery({ queryKey: ['settings'], queryFn: () => api.get<Settings>('/settings') });
  const { data: form, error } = useQuery({ queryKey: ['form', type?.id], enabled: !!type, queryFn: () => api.get<Template>(`/ppl-types/${type!.id}/form`) });
  if (!type) return (<><h1>New PPL</h1><p className="mb-4 text-muted-foreground">Choose the type of request.</p><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{types?.filter((t) => t.isActive).map((t) => <button key={t.id} onClick={() => setType(t)} className="rounded-lg border bg-card p-4 text-left hover:border-primary focus-visible:ring-2 focus-visible:ring-ring"><span className="font-medium">{t.name}</span><span className="block text-xs text-muted-foreground">{t.description ?? `ORE-${t.numberCode}-...`}</span></button>)}</div></>);
  return (<><div className="mb-4 flex items-center justify-between"><h1>New PPL: {type.name}</h1><Button variant="outline" size="sm" onClick={() => setType(null)}>Change type</Button></div>{error ? <p className="text-destructive">{(error as Error).message}</p> : form && settings ? <PplForm key={form.id} template={form} vatRate={settings.vatRate} /> : <p>Loading...</p>}</>);
}
