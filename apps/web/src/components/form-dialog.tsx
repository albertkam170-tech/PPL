'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { useId } from 'react';
import { useForm, type FieldValues } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { ApiError } from '@/lib/api';
import { Button } from './ui/button';
import { Dialog } from './ui/dialog';
import { Input, Label, NativeSelect, Textarea } from './ui/input';

export interface FieldDef { name: string; label: string; type?: 'text' | 'password' | 'number' | 'textarea' | 'select' | 'checkbox' | 'checks'; options?: { value: string; label: string }[]; hint?: string }
export const Message = ({ children, id }: { children?: React.ReactNode; id?: string }) => (children ? <p id={id} role="alert" className="text-xs text-destructive">{children}</p> : null);

/** A dialog with a validated form, used by every master-data screen. */
export function FormDialog({ title, description, schema, fields, values, onClose, onSave, saveLabel = 'Save' }: { title: string; description?: string; schema: z.ZodType; fields: FieldDef[]; values: FieldValues; onClose: () => void; onSave: (v: any) => Promise<unknown>; saveLabel?: string }) {
  const uid = useId();
  const f = useForm({ resolver: zodResolver(schema as never), defaultValues: values });
  const { errors, isSubmitting } = f.formState;
  const save = f.handleSubmit(async (v) => {
    try { await onSave(v); toast.success('Saved'); onClose(); } catch (e) {
      const errs = e instanceof ApiError ? e.errors : [];
      errs.forEach((x) => f.setError(x.path, { message: x.message }));
      const elsewhere = errs.filter((x) => !fields.some((d) => d.name === x.path));
      if (!errs.length || elsewhere.length) toast.error(elsewhere[0]?.message ?? (e as Error).message);
    }
  });
  return (
    <Dialog open onClose={onClose} title={title} description={description}>
      <form onSubmit={save} className="space-y-3" noValidate>
        {fields.map((d) => {
          const err = errors[d.name]?.message as string | undefined;
          const p = { id: `${uid}-${d.name}`, 'aria-invalid': !!err, 'aria-describedby': err ? `${uid}-${d.name}-e` : undefined };
          if (d.type === 'checkbox') return <label key={d.name} className="flex items-center gap-2"><input type="checkbox" className="size-4" {...f.register(d.name)} />{d.label}</label>;
          return (
            <div key={d.name} className="space-y-1">
              {d.type === 'checks' ? (
                <fieldset><legend className="mb-1 text-xs font-medium">{d.label}</legend><div className="grid grid-cols-1 gap-1 sm:grid-cols-2">{d.options!.map((o) => <label key={o.value} className="flex items-center gap-2 text-sm"><input type="checkbox" value={o.value} className="size-4" {...f.register(d.name)} />{o.label}</label>)}</div></fieldset>
              ) : (<>
                <Label htmlFor={p.id}>{d.label}</Label>
                {d.type === 'select' ? <NativeSelect {...p} {...f.register(d.name, { setValueAs: (v) => (v === '' ? null : v) })}>{d.options!.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</NativeSelect>
                  : d.type === 'textarea' ? <Textarea {...p} {...f.register(d.name)} />
                  : <Input {...p} type={d.type ?? 'text'} step="any" autoComplete={d.type === 'password' ? 'new-password' : 'off'} {...f.register(d.name, d.type === 'number' ? { valueAsNumber: true } : {})} />}
              </>)}
              {d.hint && <p className="text-xs text-muted-foreground">{d.hint}</p>}
              <Message id={`${uid}-${d.name}-e`}>{err}</Message>
            </div>
          );
        })}
        <div className="flex justify-end gap-2 pt-2"><Button variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={isSubmitting}>{saveLabel}</Button></div>
      </form>
    </Dialog>
  );
}
export function ConfirmDialog({ title, text, action, destructive, onClose, onConfirm }: { title: string; text: string; action: string; destructive?: boolean; onClose: () => void; onConfirm: () => Promise<unknown> }) {
  const f = useForm();
  return <Dialog open onClose={onClose} title={title} description={text}><form className="flex justify-end gap-2" onSubmit={f.handleSubmit(async () => { try { await onConfirm(); onClose(); } catch (e) { toast.error((e as Error).message); } })}><Button variant="outline" onClick={onClose}>Back</Button><Button type="submit" variant={destructive ? 'destructive' : 'default'} disabled={f.formState.isSubmitting}>{action}</Button></form></Dialog>;
}
