import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import { cn } from '@/lib/utils';
export const buttonVariants = cva('inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0', {
  variants: {
    variant: { default: 'bg-primary text-primary-foreground hover:bg-primary/90', outline: 'border border-input bg-card hover:bg-muted', ghost: 'hover:bg-muted', destructive: 'bg-destructive text-white hover:bg-destructive/90', link: 'text-primary underline-offset-4 hover:underline' },
    size: { default: 'h-9 px-4', sm: 'h-8 px-3 text-xs', icon: 'size-8' },
  }, defaultVariants: { variant: 'default', size: 'default' },
});
export function Button({ className, variant, size, asChild, type = 'button', ...p }: React.ComponentProps<'button'> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const C = asChild ? Slot.Root : 'button';
  return <C type={asChild ? undefined : type} className={cn(buttonVariants({ variant, size }), className)} {...p} />;
}
