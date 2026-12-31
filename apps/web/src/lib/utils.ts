import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { FormField } from '@ppl/shared';
export const cn = (...v: ClassValue[]) => twMerge(clsx(v));
const nf = (d: number) => new Intl.NumberFormat('id-ID', { maximumFractionDigits: d });
type Num = string | number | null | undefined;
const empty = (v: Num) => v === null || v === undefined || v === '';
export const rupiah = (v: Num) => (empty(v) ? '-' : `Rp ${nf(0).format(Number(v))}`);
export const compactRp = (v: number) => `Rp ${new Intl.NumberFormat('id-ID', { notation: 'compact', maximumFractionDigits: 1 }).format(v)}`;
export const number = (v: Num, d = 2) => (empty(v) ? '-' : nf(d).format(Number(v)));
export const percent = (v: Num) => (empty(v) ? '-' : `${nf(2).format(Number(v) * 100)}%`);
export const dateTime = (v?: string | null) => (v ? new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' }).format(new Date(v)) : '-');
export const day = (v?: string | null) => (v ? new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(v)) : '-');
export const fileSize = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
export function show(f: Pick<FormField, 'type' | 'format'>, v: unknown): string {
  if (v === null || v === undefined || v === '') return '-';
  const k = f.type === 'FORMULA' ? f.format ?? 'NUMBER' : f.type;
  if (k === 'CURRENCY') return rupiah(v as Num);
  if (k === 'PERCENT') return f.type === 'FORMULA' ? percent(v as Num) : `${number(v as Num)}%`;
  if (k === 'NUMBER') return number(v as Num);
  if (k === 'BOOLEAN') return v ? 'Yes' : 'No';
  return String(v);
}
