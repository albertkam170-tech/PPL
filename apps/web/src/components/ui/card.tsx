import * as React from 'react';
import { cn } from '@/lib/utils';
export const Card = ({ className, ...p }: React.ComponentProps<'section'>) => <section className={cn('rounded-lg border bg-card p-5', className)} {...p} />;
export function CardHeader({ title, children, hint }: { title: string; hint?: string; children?: React.ReactNode }) {
  return <div className="mb-4 flex flex-wrap items-start justify-between gap-2"><div><h2>{title}</h2>{hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}</div>{children && <div className="flex flex-wrap gap-2">{children}</div>}</div>;
}
