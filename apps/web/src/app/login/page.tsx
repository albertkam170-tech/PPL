'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { loginSchema } from '@ppl/shared';
import { Message } from '@/components/form-dialog';
import { useSession } from '@/components/providers';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/input';
import { api } from '@/lib/api';

export default function Login() {
  const { setUser } = useSession();
  const [error, setError] = useState('');
  const f = useForm({ resolver: zodResolver(loginSchema), defaultValues: { username: '', password: '' } });
  const e = f.formState.errors;
  return (
    <main className="grid min-h-screen place-items-center p-4"><Card className="w-full max-w-sm p-7">
      <h1>PPL Management System</h1><p className="mb-5 mt-1 text-muted-foreground">PT Ore International Distribution</p>
      <form noValidate className="space-y-4" onSubmit={f.handleSubmit(async (v) => { setError(''); try { setUser(await api.login(v.username, v.password)); } catch (x) { setError((x as Error).message); } })}>
        <div className="space-y-1"><Label htmlFor="u">User name or e-mail</Label><Input id="u" autoComplete="username" autoFocus aria-invalid={!!e.username} {...f.register('username')} /><Message>{e.username?.message}</Message></div>
        <div className="space-y-1"><Label htmlFor="p">Password</Label><Input id="p" type="password" autoComplete="current-password" aria-invalid={!!e.password} {...f.register('password')} /><Message>{e.password?.message}</Message></div>
        <Message>{error}</Message>
        <Button type="submit" className="w-full" disabled={f.formState.isSubmitting}>Sign in</Button>
      </form>
    </Card></main>
  );
}
