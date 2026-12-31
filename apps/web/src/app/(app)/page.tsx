'use client';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, LabelList, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { PPL_STATUSES } from '@ppl/shared';
import { FilterBar, PplList, type Filters } from '@/components/ppl-list';
import { useCan } from '@/components/providers';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { api, query } from '@/lib/api';
import { compactRp, number, percent, rupiah } from '@/lib/utils';

interface Group { name: string; count: number; proposed: number; approved: number; actual: number }
interface Data { status: { status: string; _count: number }[]; waiting: number; overdue: number; approved: { count: number; budget: number; actual: number }; monthly: { month: string; count: number; proposed: number; approved: number }[]; byType: Group[]; byRegion: Group[]; byBrand: Group[]; turnaround: { name: string; count: number; hours: number; late: number }[] }
const Tile = ({ label, value, sub }: { label: string; value: string; sub?: React.ReactNode }) => <Card className="p-4"><div className="text-xs text-muted-foreground">{label}</div><div className="mt-1 text-2xl font-semibold">{value}</div>{sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}</Card>;
const month = (m: string) => new Intl.DateTimeFormat('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' }).format(new Date(`${m}-01T00:00:00Z`));
function Tip({ active, payload, label }: { active?: boolean; payload?: { name: string; value: number; color: string; payload: { count: number; approved?: number; actual?: number } }[]; label?: string }) {
  if (!active || !payload?.length) return null;
  const r = payload[0]!.payload;
  return <div className="rounded-md border bg-card px-3 py-2 text-xs shadow-md"><div className="mb-1 font-medium">{label}</div>{payload.map((p) => <div key={p.name} className="flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: p.color }} />{p.name}: <b className="tabular-nums">{rupiah(p.value)}</b></div>)}{payload.length === 1 && <div>Approved: {rupiah(r.approved)}<br />Realised: {rupiah(r.actual)}</div>}<div className="text-muted-foreground">{r.count} PPL</div></div>;
}
function Table({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-xs text-muted-foreground">{head.map((h, i) => <th key={h} scope="col" className={`py-1.5 font-medium ${i ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr></thead><tbody>{rows.map((r) => <tr key={r[0]} className="border-b last:border-0">{r.map((c, i) => <td key={i} className={`py-1.5 ${i ? 'text-right tabular-nums' : ''}`}>{c}</td>)}</tr>)}</tbody></table></div>;
}
const tick = { fill: 'var(--ink-2)', fontSize: 12 };
function ChartCard({ title, hint, table, height, children, empty }: { title: string; hint: string; table: React.ReactNode; height: number; children: React.ReactElement; empty: boolean }) {
  const [asTable, setAsTable] = useState(false);
  return <Card className="min-w-0"><CardHeader title={title} hint={hint}>{!empty && <Button variant="ghost" size="sm" aria-pressed={asTable} onClick={() => setAsTable(!asTable)}>{asTable ? 'Chart' : 'Table'}</Button>}</CardHeader>{empty ? <p className="py-8 text-center text-muted-foreground">No submitted PPL in this selection.</p> : asTable ? table : <ResponsiveContainer width="100%" height={height}>{children}</ResponsiveContainer>}</Card>;
}
function Ranking({ title, rows }: { title: string; rows: Group[] }) {
  return <ChartCard title={title} hint="Proposed cost including VAT" empty={!rows.length} height={rows.length * 36 + 10} table={<Table head={['', 'PPL', 'Proposed', 'Approved', 'Realised']} rows={rows.map((r) => [r.name, r.count, rupiah(r.proposed), rupiah(r.approved), rupiah(r.actual)])} />}>
    <BarChart data={rows} layout="vertical" margin={{ right: 90, left: 0 }}><XAxis type="number" hide /><YAxis type="category" dataKey="name" width={130} tick={tick} tickLine={false} axisLine={{ stroke: 'var(--axis)' }} interval={0} /><Tooltip content={<Tip />} cursor={{ fill: 'var(--muted)', fillOpacity: 0.5 }} /><Bar dataKey="proposed" name="Proposed" fill="var(--series-1)" barSize={18} radius={[0, 4, 4, 0]} isAnimationActive={false}><LabelList dataKey="proposed" position="right" formatter={((v: unknown) => compactRp(Number(v))) as never} fill="var(--foreground)" fontSize={12} /></Bar></BarChart>
  </ChartCard>;
}
export default function Dashboard() {
  const can = useCan(); const [filter, setFilter] = useState<Filters>({});
  const allowed = can('report.view');
  const { data: d, error } = useQuery({ queryKey: ['ppl', 'dashboard', filter], enabled: allowed, queryFn: () => api.get<Data>(`/reports/dashboard${query(filter)}`), placeholderData: keepPreviousData });
  if (!allowed) return <><h1 className="mb-4">PPL requests</h1><PplList /></>;
  if (error) return <p className="text-destructive">{(error as Error).message}</p>;
  const count = (s: string) => d?.status.find((x) => x.status === s)?._count ?? 0;
  return (<>
    <h1 className="mb-4">Dashboard</h1>
    <FilterBar value={filter} onChange={setFilter} withStatus={false} />
    {!d ? <p>Loading...</p> : <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Waiting for my approval" value={number(d.waiting)} sub={can('ppl.approve') && <Link className="text-primary hover:underline" href="/approvals">Open approvals</Link>} />
        <Tile label="In approval" value={number(count('IN_APPROVAL'))} sub={`${d.overdue} step(s) overdue`} />
        <Tile label="Approved budget" value={compactRp(d.approved.budget)} sub={`${d.approved.count} approved PPL`} />
        <Tile label="Realised cost" value={compactRp(d.approved.actual)} sub={d.approved.budget ? `${percent(d.approved.actual / d.approved.budget)} of the approved budget` : undefined} />
      </div>
      <Card className="flex flex-wrap gap-x-8 gap-y-3 p-4">{PPL_STATUSES.map((s) => <div key={s} className="flex items-center gap-2"><StatusBadge value={s} /><span className="font-semibold tabular-nums">{count(s)}</span></div>)}</Card>
      <ChartCard title="Cost per month" hint="By month of submission, including VAT" empty={!d.monthly.length} height={280} table={<Table head={['Month', 'PPL', 'Proposed', 'Approved']} rows={d.monthly.map((m) => [month(m.month), m.count, rupiah(m.proposed), rupiah(m.approved)])} />}>
        <BarChart data={d.monthly.map((m) => ({ ...m, month: month(m.month) }))} barGap={2} margin={{ left: 20 }}><CartesianGrid vertical={false} stroke="var(--grid)" /><XAxis dataKey="month" tick={tick} tickLine={false} axisLine={{ stroke: 'var(--axis)' }} /><YAxis tick={tick} tickLine={false} axisLine={false} tickFormatter={compactRp} width={70} /><Tooltip content={<Tip />} cursor={{ fill: 'var(--muted)', fillOpacity: 0.5 }} /><Legend itemSorter={null} align="left" verticalAlign="top" iconType="circle" iconSize={8} height={30} formatter={(v) => <span style={{ color: 'var(--ink-2)', fontSize: 12 }}>{v}</span>} /><Bar dataKey="proposed" name="Proposed" fill="var(--series-1)" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} /><Bar dataKey="approved" name="Approved" fill="var(--series-2)" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} /></BarChart>
      </ChartCard>
      <div className="grid gap-4 lg:grid-cols-2"><Ranking title="Cost by type" rows={d.byType} /><Ranking title="Cost by region" rows={d.byRegion} /><Ranking title="Cost by brand" rows={d.byBrand} />
        <Card><CardHeader title="Approval time per step" hint="Average time from arrival to decision" />{d.turnaround.length ? <Table head={['Step', 'Decisions', 'Average', 'Late']} rows={d.turnaround.map((t) => [t.name, t.count, t.hours < 48 ? `${number(t.hours, 1)} h` : `${number(t.hours / 24, 1)} days`, t.late])} /> : <p className="py-8 text-center text-muted-foreground">No decisions yet.</p>}</Card></div>
    </div>}
  </>);
}
