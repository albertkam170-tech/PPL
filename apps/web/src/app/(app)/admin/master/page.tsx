'use client';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { Plus, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { brandSchema, citySchema, outletSchema, picAreaSchema } from '@ppl/shared';
import { DataTable } from '@/components/data-table';
import { FormDialog, type FieldDef } from '@/components/form-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api, ApiError, query } from '@/lib/api';
import type { Brand, City, Outlet, Page, TaxObject, UserOption, Zone } from '@/lib/types';
import { cn, percent } from '@/lib/utils';
type Row = City & { region: string; zone: string };
const opts = (l: { id: string; name: string }[], first?: string) => [...(first ? [{ value: '', label: first }] : []), ...l.map((x) => ({ value: x.id, label: x.name }))];
const col = <T,>(id: string, header: string, f: (r: T) => React.ReactNode): ColumnDef<T, any> => ({ id, header, cell: ({ row }) => f(row.original) });
const Vacant = () => <Badge tone="warn">Vacant</Badge>;
export default function MasterPage() {
  const qc = useQueryClient(); const file = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<'Areas' | 'Outlets' | 'Brands' | 'Tax objects'>('Areas'); const [search, setSearch] = useState(''); const [page, setPage] = useState(1); const [dialog, setDialog] = useState<React.ReactNode>(null);
  const { data: zones } = useQuery({ queryKey: ['areas'], queryFn: () => api.get<Zone[]>('/master/areas') });
  const { data: people } = useQuery({ queryKey: ['user-options'], queryFn: () => api.get<UserOption[]>('/users/options') });
  const { data: brands } = useQuery({ queryKey: ['brands'], queryFn: () => api.get<Brand[]>('/master/brands') });
  const { data: tax } = useQuery({ queryKey: ['tax'], queryFn: () => api.get<TaxObject[]>('/master/tax-objects') });
  const { data: outlets } = useQuery({ queryKey: ['outlets', 'admin', page, search], enabled: tab === 'Outlets', queryFn: () => api.get<Page<Outlet>>(`/master/outlets${query({ page, search })}`), placeholderData: keepPreviousData });
  const regions = zones?.flatMap((z) => z.regions) ?? [];
  const cities: Row[] = zones?.flatMap((z) => z.regions.flatMap((r) => r.cities.map((c) => ({ ...c, region: r.name, zone: z.name })))) ?? [];
  const shown = cities.filter((c) => `${c.name} ${c.region} ${c.picArea?.manager?.fullName ?? ''} ${c.picArea?.supervisor?.fullName ?? ''}`.toLowerCase().includes(search.toLowerCase()));
  const save = (path: string, id: string | undefined, key: string) => async (v: unknown) => { await (id ? api.put(`${path}/${id}`, v) : api.post(path, v)); await qc.invalidateQueries({ queryKey: [key] }); };
  const close = () => setDialog(null);
  const role = (code: string) => people?.filter((p) => p.roles.includes(code)).map((p) => ({ id: p.id, name: p.fullName })) ?? [];
  const pic = (c: Row) => setDialog(<FormDialog title={`PIC area: ${c.name}`} schema={picAreaSchema} values={{ managerId: c.picArea?.manager?.id ?? '', supervisorId: c.picArea?.supervisor?.id ?? '' }} fields={[{ name: 'managerId', label: 'ASM (manager area)', type: 'select', options: opts(role('ASM'), 'Vacant') }, { name: 'supervisorId', label: 'ASS (supervisor area)', type: 'select', options: opts(role('ASS'), 'Vacant') }]} onClose={close} onSave={async (v) => { await api.put(`/master/cities/${c.id}/pic`, v); await qc.invalidateQueries({ queryKey: ['areas'] }); }} />);
  const city = () => setDialog(<FormDialog title="Add city" schema={citySchema} values={{ name: '', regionId: '' }} fields={[{ name: 'name', label: 'Name' }, { name: 'regionId', label: 'Region', type: 'select', options: opts(regions, 'Choose...') }]} onClose={close} onSave={save('/master/cities', undefined, 'areas')} />);
  const brand = (b?: Brand) => setDialog(<FormDialog title={b ? 'Edit brand' : 'Add brand'} schema={brandSchema} values={b ?? { code: '', name: '', isActive: true }} fields={[{ name: 'code', label: 'Code' }, { name: 'name', label: 'Name' }, { name: 'isActive', label: 'Active', type: 'checkbox' }]} onClose={close} onSave={save('/master/brands', b?.id, 'brands')} />);
  const outletFields: FieldDef[] = [{ name: 'code', label: 'Kode toko' }, { name: 'name', label: 'Nama outlet' }, { name: 'cityId', label: 'Kota', type: 'select', options: opts(cities, 'Choose...') }, { name: 'channel', label: 'MT / GT', type: 'select', options: [{ value: '', label: '-' }, { value: 'MT', label: 'MT' }, { value: 'GT', label: 'GT' }] }, { name: 'address', label: 'Alamat', type: 'textarea' }, { name: 'picName', label: 'PIC' }, { name: 'picPhone', label: 'Telepon' }, { name: 'taxEntity', label: 'Bentuk usaha', type: 'select', options: [{ value: '', label: '-' }, { value: 'BADAN', label: 'Badan' }, { value: 'ORANG_PRIBADI', label: 'Orang pribadi' }] }, { name: 'isPkp', label: 'PKP', type: 'checkbox' }, { name: 'isActive', label: 'Active', type: 'checkbox' }];
  const outlet = (o?: Outlet) => setDialog(<FormDialog title={o ? 'Edit outlet' : 'Add outlet'} schema={outletSchema} values={o ? { ...o, isPkp: !!o.isPkp } : { code: '', name: '', cityId: '', channel: null, address: '', picName: '', picPhone: '', taxEntity: null, isPkp: false, isActive: true }} fields={outletFields} onClose={close} onSave={save('/master/outlets', o?.id, 'outlets')} />);
  const upload = async (f: File) => { const b = new FormData(); b.append('file', f); try { const r = await api.post<{ imported: number }>('/master/outlets/import', b); toast.success(`${r.imported} outlets imported`); await qc.invalidateQueries({ queryKey: ['outlets'] }); } catch (e) { toast.error((e as Error).message, { duration: 15_000, description: e instanceof ApiError ? e.errors.slice(0, 5).map((x) => `${x.path}: ${x.message}`).join('\n') : undefined }); } };
  const editBtn = (f: () => void) => <Button variant="outline" size="sm" onClick={f}>Edit</Button>;
  const yes = (b: boolean) => (b ? <Badge tone="good">Active</Badge> : <Badge>Inactive</Badge>);
  const p = (v: string | null) => (v ? percent(v) : '-');
  return (<>
    <h1 className="mb-3">Master data</h1>
    <div className="mb-4 flex flex-wrap items-center gap-2 border-b" role="tablist">{(['Areas', 'Outlets', 'Brands', 'Tax objects'] as const).map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => { setTab(t); setSearch(''); setPage(1); }} className={cn('-mb-px border-b-2 border-transparent px-3 py-2', tab === t && 'border-primary font-medium')}>{t}</button>)}</div>
    <div className="mb-3 flex flex-wrap gap-2">{tab !== 'Brands' && tab !== 'Tax objects' && <Input type="search" aria-label="Search" placeholder="Search" className="w-64" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />}
      {tab === 'Areas' && <Button onClick={city}><Plus />Add city</Button>}{tab === 'Brands' && <Button onClick={() => brand()}><Plus />Add brand</Button>}
      {tab === 'Outlets' && <><Button onClick={() => outlet()}><Plus />Add outlet</Button><Button variant="outline" onClick={() => file.current?.click()}><Upload />Import Excel</Button><input ref={file} type="file" hidden accept=".xlsx" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f); }} /></>}</div>
    {tab === 'Areas' && <DataTable rows={shown} loading={!zones} columns={[col<Row>('z', 'Zone', (c) => c.zone), col<Row>('r', 'Region', (c) => c.region), col<Row>('c', 'City', (c) => c.name), col<Row>('m', 'ASM', (c) => c.picArea?.manager?.fullName ?? <Vacant />), col<Row>('s', 'ASS', (c) => c.picArea?.supervisor?.fullName ?? <Vacant />), col<Row>('a', '', (c) => editBtn(() => pic(c)))]} />}
    {tab === 'Outlets' && <><p className="mb-3 text-xs text-muted-foreground">Excel columns in row 1: KODE, NAMA, KOTA (required), MT/GT, ALAMAT, PIC, TELEPON, BADAN/OP, PKP. An existing code is updated.</p><DataTable rows={outlets?.items} total={outlets?.total} page={page} onPage={setPage} loading={!outlets} empty="No outlets yet. Import the outlet list from Excel." columns={[col<Outlet>('k', 'Kode', (o) => o.code), col<Outlet>('n', 'Nama', (o) => o.name), col<Outlet>('c', 'Kota', (o) => o.city.name), col<Outlet>('t', 'MT/GT', (o) => o.channel ?? '-'), col<Outlet>('s', 'Status', (o) => yes(o.isActive)), col<Outlet>('a', '', (o) => editBtn(() => outlet(o)))]} /></>}
    {tab === 'Brands' && <DataTable rows={brands} columns={[col<Brand>('k', 'Code', (b) => b.code), col<Brand>('n', 'Name', (b) => b.name), col<Brand>('s', 'Status', (b) => yes(b.isActive)), col<Brand>('a', '', (b) => editBtn(() => brand(b)))]} />}
    {tab === 'Tax objects' && <DataTable rows={tax} columns={[col<TaxObject>('c', 'Jenis perjanjian', (t) => t.category), col<TaxObject>('n', 'Objek', (t) => t.name), col<TaxObject>('1', 'PPN', (t) => p(t.ppn)), col<TaxObject>('2', 'Badan: PPh 23', (t) => p(t.badanPph23)), col<TaxObject>('3', 'Badan: PPh 4(2)', (t) => p(t.badanPph42)), col<TaxObject>('4', 'OP: PPh pasal 17', (t) => t.opPph17 ?? '-'), col<TaxObject>('5', 'OP: PPh 4(2)', (t) => p(t.opPph42))]} />}
    {dialog}
  </>);
}
