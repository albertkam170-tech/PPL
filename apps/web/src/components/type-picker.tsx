'use client';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { api } from '@/lib/api';
import type { PplType } from '@/lib/types';
import { NativeSelect } from './ui/input';
export const useTypes = () => useQuery({ queryKey: ['types'], queryFn: () => api.get<PplType[]>('/ppl-types') }).data;
export function TypePicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const types = useTypes();
  useEffect(() => { if (!value && types?.[0]) onChange(types[0].id); }, [types, value, onChange]);
  return <NativeSelect aria-label="PPL type" className="w-64" value={value} onChange={(e) => onChange(e.target.value)}>{types?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</NativeSelect>;
}
