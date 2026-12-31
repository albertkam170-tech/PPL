import * as React from 'react';
import { cn } from '@/lib/utils';
const field = 'w-full rounded-md border border-input bg-card px-3 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:bg-muted disabled:text-muted-foreground aria-invalid:border-destructive';
export const Input = ({ className, ...p }: React.ComponentProps<'input'>) => <input className={cn(field, 'h-9', className)} {...p} />;
export const Textarea = ({ className, ...p }: React.ComponentProps<'textarea'>) => <textarea rows={3} className={cn(field, 'py-2', className)} {...p} />;
export const NativeSelect = ({ className, ...p }: React.ComponentProps<'select'>) => <select className={cn(field, 'h-9 pr-8', className)} {...p} />;
export const Label = ({ className, ...p }: React.ComponentProps<'label'>) => <label className={cn('text-xs font-medium text-foreground', className)} {...p} />;
