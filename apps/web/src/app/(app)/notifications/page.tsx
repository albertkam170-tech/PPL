'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { api } from '@/lib/api';
import { cn, dateTime } from '@/lib/utils';
interface N { id: string; pplId: string | null; title: string; body: string; readAt: string | null; createdAt: string }
export default function Notifications() {
  const qc = useQueryClient(); const [page, setPage] = useState(1);
  const { data } = useQuery({ queryKey: ['notifications', page], queryFn: () => api.get<{ items: N[]; total: number; unread: number }>(`/notifications?page=${page}`) });
  const read = async (id?: string) => { await api.post(id ? `/notifications/${id}/read` : '/notifications/read-all'); await qc.invalidateQueries({ queryKey: ['notifications'] }); };
  return (<>
    <div className="mb-4 flex justify-between"><h1>Notifications</h1><Button variant="outline" size="sm" disabled={!data?.unread} onClick={() => read()}>Mark all as read</Button></div>
    <Card className="p-0">{!data?.items.length && <p className="p-6 text-center text-muted-foreground">{data ? 'No notifications' : 'Loading...'}</p>}<ul className="divide-y">{data?.items.map((n) => <li key={n.id} className="flex gap-3 px-4 py-3"><span aria-label={n.readAt ? undefined : 'Unread'} className={cn('mt-1.5 size-2 shrink-0 rounded-full', n.readAt ? 'bg-transparent' : 'bg-primary')} /><div className="flex-1">{n.pplId ? <Link className="font-medium hover:underline" href={`/ppl/${n.pplId}`} onClick={() => { if (!n.readAt) void read(n.id); }}>{n.title}</Link> : <span className="font-medium">{n.title}</span>}<p className="whitespace-pre-line text-muted-foreground">{n.body}</p></div><time className="whitespace-nowrap text-xs text-muted-foreground">{dateTime(n.createdAt)}</time></li>)}</ul></Card>
    {data && data.total > 20 && <div className="mt-3 flex justify-end gap-2"><Button variant="outline" size="sm" disabled={page === 1} onClick={() => setPage(page - 1)}>Newer</Button><Button variant="outline" size="sm" disabled={page * 20 >= data.total} onClick={() => setPage(page + 1)}>Older</Button></div>}
  </>);
}
