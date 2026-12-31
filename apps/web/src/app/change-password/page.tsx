'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { changePasswordSchema } from '@ppl/shared';
import { Message } from '@/components/form-dialog';
import { useSession } from '@/components/providers';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';
import { api } from '@/lib/api';

const schema = changePasswordSchema.extend({ repeat: z.string() }).refine((v) => v.repeat === v.newPassword, { message: 'The passwords are not the same', path: ['repeat'] });
export default function ChangePassword() {
  const { signOut } = useSession();
  const f = useForm({ resolver: zodResolver(schema), defaultValues: { currentPassword: '', newPassword: '', repeat: '' } });
  return (
    <main className="grid min-h-screen place-items-center p-4"><Card className="w-full max-w-sm p-7">
      <h1>Change your password</h1><p className="mb-5 mt-1 text-muted-foreground">At least 12 characters, with upper case, lower case and a digit. You sign in again afterwards.</p>
      <form noValidate className="space-y-4" onSubmit={f.handleSubmit(async (v) => { try { await api.post('/auth/change-password', { currentPassword: v.currentPassword, newPassword: v.newPassword }); toast.success('Password changed. Please sign in.'); await signOut(); } catch (e) { f.setError('currentPassword', { message: (e as Error).message }); } })}>
        {([['currentPassword', 'Current password', 'current-password'], ['newPassword', 'New password', 'new-password'], ['repeat', 'Repeat the new password', 'new-password']] as const).map(([n, l, a]) => <div key={n} className="space-y-1"><Label htmlFor={n}>{l}</Label><Input id={n} type="password" autoComplete={a} {...f.register(n)} /><Message>{f.formState.errors[n]?.message}</Message></div>)}
        <Button type="submit" className="w-full" disabled={f.formState.isSubmitting}>Change password</Button>
        <Button variant="ghost" className="w-full" onClick={signOut}>Sign out</Button>
      </form>
    </Card></main>
  );
}
