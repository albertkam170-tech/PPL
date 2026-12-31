'use client';
import { useQuery } from '@tanstack/react-query';
import { Bell, Building2, ClipboardCheck, FileText, FormInput, GitBranch, History, LayoutDashboard, LogOut, Menu, Plus, Settings, UserCheck, Users } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { useCan, useMe, useSession } from '@/components/providers';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

const NAV = [
  { href: '/', label: 'Dashboard', icon: LayoutDashboard, perm: 'report.view' }, { href: '/ppl', label: 'PPL requests', icon: FileText }, { href: '/ppl/new', label: 'New PPL', icon: Plus, perm: 'ppl.create' }, { href: '/approvals', label: 'Approvals', icon: ClipboardCheck, perm: 'ppl.approve' }, { href: '/notifications', label: 'Notifications', icon: Bell },
  { group: 'Administration' },
  { href: '/admin/users', label: 'Users & roles', icon: Users, perm: 'user.manage' }, { href: '/admin/master', label: 'Master data', icon: Building2, perm: 'master.manage' }, { href: '/admin/forms', label: 'Form builder', icon: FormInput, perm: 'template.manage' }, { href: '/admin/workflows', label: 'Workflows', icon: GitBranch, perm: 'workflow.manage' },
  { href: '/admin/approvers', label: 'Approvers', icon: UserCheck, perm: 'workflow.manage' }, { href: '/admin/audit', label: 'Audit log', icon: History, perm: 'audit.view' }, { href: '/admin/settings', label: 'Settings', icon: Settings, perm: 'setting.manage' },
] as const;
export default function AppLayout({ children }: { children: React.ReactNode }) {
  const me = useMe(); const can = useCan(); const { signOut } = useSession(); const path = usePathname();
  const [open, setOpen] = useState(false);
  const { data: n } = useQuery({ queryKey: ['notifications', 'unread'], queryFn: () => api.get<{ unread: number }>('/notifications?pageSize=1'), refetchInterval: 60_000 });
  const { data: inbox } = useQuery({ queryKey: ['inbox', 'count'], queryFn: () => api.get<{ total: number }>('/ppl/inbox?pageSize=1'), refetchInterval: 60_000, enabled: can('ppl.approve') });
  const counts: Record<string, number | undefined> = { '/notifications': n?.unread, '/approvals': inbox?.total };
  const items = NAV.filter((i) => !('perm' in i) || can(i.perm));
  // The longest matching address is the active one.
  const active = items.filter((i) => 'href' in i && (path === i.href || (i.href !== '/' && path.startsWith(`${i.href}/`)))).sort((a, b) => ('href' in b ? b.href.length : 0) - ('href' in a ? a.href.length : 0))[0];
  return (
    <div className="min-h-screen lg:pl-60">
      <header className="sticky top-0 z-20 flex h-12 items-center gap-3 border-b bg-card px-4 lg:hidden"><button aria-label="Menu" aria-expanded={open} onClick={() => setOpen(!open)}><Menu className="size-5" /></button><span className="font-semibold">PPL Management</span></header>
      {open && <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={() => setOpen(false)} />}
      <aside className={cn('fixed inset-y-0 left-0 z-30 flex w-60 flex-col bg-sidebar text-white lg:flex', open ? 'flex' : 'hidden')}>
        <div className="px-5 py-4"><div className="font-semibold">PPL Management</div><div className="text-xs text-white/70">PT Ore International Distribution</div></div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3">
          {items.map((i, k) => 'group' in i ? (items[k + 1] ? <div key={i.group} className="px-2 pb-1 pt-4 text-xs text-white/60">{i.group}</div> : null) : (
            <Link key={i.href} href={i.href} onClick={() => setOpen(false)} aria-current={active === i ? 'page' : undefined} className={cn('flex items-center gap-2.5 rounded-md px-2.5 py-2 hover:bg-white/10', active === i && 'bg-white/15 font-medium')}>
              <i.icon className="size-4" />{i.label}{!!counts[i.href] && <span className="ml-auto rounded-full bg-white px-1.5 text-xs font-semibold text-sidebar">{counts[i.href]}</span>}
            </Link>))}
        </nav>
        <div className="border-t border-white/15 p-4 text-xs"><div className="font-medium">{me.fullName}</div><div className="mb-2 text-white/70">{me.roles.join(', ') || 'No role'}</div>
          <div className="flex gap-3"><Link className="underline-offset-2 hover:underline" href="/change-password">Password</Link><button className="flex items-center gap-1 hover:underline" onClick={signOut}><LogOut className="size-3" />Sign out</button></div></div>
      </aside>
      <main className="mx-auto max-w-7xl p-4 lg:p-6">{children}</main>
    </div>
  );
}
