'use client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Toaster } from 'sonner';
import { api, ApiError, onSessionExpired, refresh, type Me } from '@/lib/api';
import { Button } from './ui/button';

const Ctx = createContext<{ user: Me | null; setUser: (u: Me | null) => void; signOut: () => Promise<void> }>(null!);
export const useSession = () => useContext(Ctx);
export const useMe = () => useContext(Ctx).user!;
export const useCan = () => { const u = useMe(); return (...p: string[]) => p.some((x) => u.permissions.includes(x)); };

export function Providers({ children }: { children: React.ReactNode }) {
  const router = useRouter(); const path = usePathname();
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: (n, e) => n < 2 && !(e instanceof ApiError && e.status < 500) } } }));
  const [user, setUser] = useState<Me | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'offline'>('loading');
  const start = useCallback(() => { setState('loading'); refresh().then((s) => { setUser(s?.user ?? null); setState('ready'); }).catch(() => setState('offline')); }, []);
  useEffect(() => { onSessionExpired(() => { setUser(null); qc.clear(); }); start(); }, [start, qc]);
  const isLogin = path === '/login'; const isPassword = path === '/change-password';
  const target = state !== 'ready' ? null : !user ? (isLogin ? null : '/login') : user.mustChangePassword ? (isPassword ? null : '/change-password') : isLogin ? '/' : null;
  useEffect(() => { if (target) router.replace(target); }, [target, router]);
  const signOut = async () => { await api.logout(); qc.clear(); setUser(null); };
  return (
    <QueryClientProvider client={qc}><Ctx.Provider value={{ user, setUser, signOut }}>
      {state === 'offline' ? <div className="grid min-h-screen place-items-center"><div className="text-center"><p className="mb-3">The server cannot be reached.</p><Button onClick={start}>Try again</Button></div></div>
        : state === 'loading' || target ? <div className="grid min-h-screen place-items-center text-muted-foreground">Loading...</div> : children}
      <Toaster position="top-right" richColors closeButton />
    </Ctx.Provider></QueryClientProvider>
  );
}
