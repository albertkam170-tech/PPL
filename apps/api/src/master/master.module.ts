import { Controller, Delete, Get, HttpCode, Injectable, Module, Post, Put, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { brandSchema, citySchema, outletSchema, pageSchema, picAreaSchema, regionSchema } from '@ppl/shared';
import { Actor, Can, CurrentActor, DocBody, fail, Id, page, ValidationFailed, ZBody, ZQuery, zodErrors } from '../common/http';
import { AuditService } from '../common/audit.service';
import { PrismaService, Repository, Tx } from '../common/prisma.service';

const person = { select: { id: true, fullName: true, isActive: true } };
const outletQuery = pageSchema.extend({ cityId: z.uuid().optional(), regionId: z.uuid().optional(), active: z.enum(['true', 'false']).optional() });
type OutletQuery = z.output<typeof outletQuery>;

@Injectable()
export class MasterRepository extends Repository {
  constructor(p: PrismaService) { super(p); }
  areas() { return this.prisma.zone.findMany({ orderBy: { name: 'asc' }, include: { regions: { orderBy: { name: 'asc' }, include: { cities: { orderBy: { name: 'asc' }, include: { picArea: { include: { manager: person, supervisor: person } } } } } } } }); }
  brands() { return this.prisma.brand.findMany({ where: { deletedAt: null }, orderBy: { name: 'asc' } }); }
  taxObjects() { return this.prisma.taxObject.findMany({ orderBy: { sortOrder: 'asc' } }); }
  async outlets(q: OutletQuery) {
    const like = q.search ? { contains: q.search.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const } : null;
    const where: Prisma.OutletWhereInput = { deletedAt: null, cityId: q.cityId, ...(q.regionId ? { city: { regionId: q.regionId } } : {}), ...(q.active ? { isActive: q.active === 'true' } : {}), ...(like ? { OR: [{ code: like }, { name: like }] } : {}) };
    const [items, total] = await Promise.all([this.prisma.outlet.findMany({ where, include: { city: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }), this.prisma.outlet.count({ where })]);
    return page(items, total, q);
  }
}

@Injectable()
export class MasterService {
  constructor(private readonly prisma: PrismaService, readonly repo: MasterRepository, private readonly audit: AuditService) {}
  private write<T extends { id: string }>(a: Actor, action: string, entity: string, detail: unknown, work: (tx: Tx) => Promise<T>) {
    return this.prisma.$transaction(async (tx) => { const r = await work(tx); await this.audit.log(a, action, entity, r.id, detail, tx); return r; });
  }
  saveRegion(id: string | null, b: z.output<typeof regionSchema>, a: Actor) { return this.write(a, 'REGION_SAVE', 'regions', b, (tx) => id ? tx.region.update({ where: { id }, data: { ...b, updatedBy: a.user.id } }) : tx.region.create({ data: { ...b, createdBy: a.user.id } })); }
  saveCity(id: string | null, b: z.output<typeof citySchema>, a: Actor) { return this.write(a, 'CITY_SAVE', 'cities', b, (tx) => id ? tx.city.update({ where: { id }, data: { ...b, updatedBy: a.user.id } }) : tx.city.create({ data: { ...b, createdBy: a.user.id, picArea: { create: { createdBy: a.user.id } } } })); }
  async savePic(cityId: string, b: z.output<typeof picAreaSchema>, a: Actor) {
    const data = { managerId: b.managerId ?? null, supervisorId: b.supervisorId ?? null };
    for (const [id, code] of [[data.managerId, 'ASM'], [data.supervisorId, 'ASS']] as const) {
      if (id && !(await this.prisma.user.findFirst({ where: { id, deletedAt: null, isActive: true, roles: { some: { role: { code } } } } }))) throw fail.bad('BAD_USER', `The person must be active and have the role ${code}`);
    }
    return this.write(a, 'PIC_AREA_SAVE', 'pic_areas', { cityId, ...data }, (tx) => tx.picArea.upsert({ where: { cityId }, create: { cityId, ...data, createdBy: a.user.id }, update: { ...data, updatedBy: a.user.id } }));
  }
  saveBrand(id: string | null, b: z.output<typeof brandSchema>, a: Actor) { return this.write(a, 'BRAND_SAVE', 'brands', b, (tx) => id ? tx.brand.update({ where: { id }, data: { ...b, updatedBy: a.user.id } }) : tx.brand.create({ data: { ...b, createdBy: a.user.id } })); }
  saveOutlet(id: string | null, b: z.output<typeof outletSchema>, a: Actor) { return this.write(a, 'OUTLET_SAVE', 'outlets', b, (tx) => id ? tx.outlet.update({ where: { id }, data: { ...b, updatedBy: a.user.id } }) : tx.outlet.create({ data: { ...b, createdBy: a.user.id } })); }
  deleteOutlet(id: string, a: Actor) { return this.write(a, 'OUTLET_DELETE', 'outlets', undefined, (tx) => tx.outlet.update({ where: { id }, data: { deletedAt: new Date(), isActive: false, updatedBy: a.user.id } })); }

  /** Columns: KODE, NAMA, KOTA, MT/GT, ALAMAT, PIC, TELEPON, BADAN/OP, PKP. All rows are saved, or none. */
  async importOutlets(buf: Buffer, a: Actor) {
    const wb = new ExcelJS.Workbook();
    try { await wb.xlsx.load(buf as unknown as ArrayBuffer); } catch { throw fail.bad('BAD_FILE', 'This is not a readable .xlsx file'); }
    const ws = wb.worksheets[0];
    if (!ws) throw fail.bad('BAD_FILE', 'The workbook is empty');
    if (ws.rowCount > 20_001) throw fail.bad('TOO_MANY', 'Import at most 20,000 outlets at a time');
    const text = (r: ExcelJS.Row, c?: number) => { const cell = c ? r.getCell(c) : null; return cell && cell.value !== null && cell.value !== undefined ? String(cell.text).trim() : ''; };
    const col: Record<string, number> = {};
    ws.getRow(1).eachCell((c, i) => { col[String(c.value ?? '').trim().toUpperCase()] = i; });
    for (const need of ['KODE', 'NAMA', 'KOTA']) if (!col[need]) throw fail.bad('BAD_FILE', `Column "${need}" is missing in row 1`);
    const cities = new Map((await this.prisma.city.findMany()).map((c) => [c.name, c.id]));
    const issues: { path: string; message: string }[] = [];
    const rows = new Map<string, z.output<typeof outletSchema>>();
    ws.eachRow((r, no) => {
      if (no === 1 || !text(r, col.KODE) && !text(r, col.NAMA)) return;
      const ent = text(r, col['BADAN/OP']).toUpperCase(); const pkp = text(r, col.PKP).toUpperCase();
      const cityId = cities.get(text(r, col.KOTA).toUpperCase());
      if (!cityId) { issues.push({ path: `Row ${no}`, message: `Unknown city "${text(r, col.KOTA)}"` }); return; }
      const v = outletSchema.safeParse({ code: text(r, col.KODE), name: text(r, col.NAMA), cityId, channel: text(r, col['MT/GT']).toUpperCase() || null, address: text(r, col.ALAMAT), picName: text(r, col.PIC), picPhone: text(r, col.TELEPON),
        taxEntity: ent ? (ent === 'BADAN' ? 'BADAN' : ent === 'OP' ? 'ORANG_PRIBADI' : ent) : null, isPkp: pkp ? ['YA', 'Y', 'PKP', 'TRUE'].includes(pkp) : null });
      if (!v.success) issues.push(...zodErrors(v.error).map((e) => ({ path: `Row ${no}`, message: `${e.path}: ${e.message}` })));
      else if (rows.has(v.data.code)) issues.push({ path: `Row ${no}`, message: `Code ${v.data.code} is listed twice` });
      else rows.set(v.data.code, v.data);
    });
    if (issues.length) throw new ValidationFailed(issues.slice(0, 50), `${issues.length} problem(s) found; nothing was imported`);
    if (!rows.size) throw fail.bad('BAD_FILE', 'No outlets found');
    await this.prisma.$transaction(async (tx) => {
      for (const o of rows.values()) await tx.outlet.upsert({ where: { code: o.code }, create: { ...o, createdBy: a.user.id }, update: { ...o, deletedAt: null, updatedBy: a.user.id } });
      await this.audit.log(a, 'OUTLET_IMPORT', 'outlets', null, { rows: rows.size }, tx);
    }, { timeout: 120_000 });
    return { imported: rows.size };
  }
}

@ApiTags('Master data') @ApiBearerAuth() @Controller('master')
export class MasterController {
  constructor(private readonly s: MasterService) {}
  /** Zones with their regions, cities and the ASM and ASS of each city. */
  @Get('areas') areas() { return this.s.repo.areas(); }
  @Get('brands') brands() { return this.s.repo.brands(); }
  @Get('tax-objects') tax() { return this.s.repo.taxObjects(); }
  @Get('outlets') outlets(@ZQuery(outletQuery) q: OutletQuery) { return this.s.repo.outlets(q); }
  @Post('regions') @Can('master.manage') @DocBody(regionSchema) addRegion(@ZBody(regionSchema) b: z.output<typeof regionSchema>, @CurrentActor() a: Actor) { return this.s.saveRegion(null, b, a); }
  @Put('regions/:id') @Can('master.manage') @DocBody(regionSchema) editRegion(@Id() id: string, @ZBody(regionSchema) b: z.output<typeof regionSchema>, @CurrentActor() a: Actor) { return this.s.saveRegion(id, b, a); }
  @Post('cities') @Can('master.manage') @DocBody(citySchema) addCity(@ZBody(citySchema) b: z.output<typeof citySchema>, @CurrentActor() a: Actor) { return this.s.saveCity(null, b, a); }
  @Put('cities/:id') @Can('master.manage') @DocBody(citySchema) editCity(@Id() id: string, @ZBody(citySchema) b: z.output<typeof citySchema>, @CurrentActor() a: Actor) { return this.s.saveCity(id, b, a); }
  @Put('cities/:id/pic') @Can('master.manage') @DocBody(picAreaSchema) pic(@Id() id: string, @ZBody(picAreaSchema) b: z.output<typeof picAreaSchema>, @CurrentActor() a: Actor) { return this.s.savePic(id, b, a); }
  @Post('brands') @Can('master.manage') @DocBody(brandSchema) addBrand(@ZBody(brandSchema) b: z.output<typeof brandSchema>, @CurrentActor() a: Actor) { return this.s.saveBrand(null, b, a); }
  @Put('brands/:id') @Can('master.manage') @DocBody(brandSchema) editBrand(@Id() id: string, @ZBody(brandSchema) b: z.output<typeof brandSchema>, @CurrentActor() a: Actor) { return this.s.saveBrand(id, b, a); }
  @Post('outlets') @Can('master.manage') @DocBody(outletSchema) addOutlet(@ZBody(outletSchema) b: z.output<typeof outletSchema>, @CurrentActor() a: Actor) { return this.s.saveOutlet(null, b, a); }
  /** Reads the workbook in memory; the file itself is not kept. */
  @Post('outlets/import') @Can('master.manage') @HttpCode(200) @ApiConsumes('multipart/form-data') @ApiBody({ schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } } })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024, files: 1 } }))
  importOutlets(@UploadedFile() f: { buffer: Buffer } | undefined, @CurrentActor() a: Actor) { if (!f) throw fail.bad('BAD_FILE', 'Choose an .xlsx file'); return this.s.importOutlets(f.buffer, a); }
  @Put('outlets/:id') @Can('master.manage') @DocBody(outletSchema) editOutlet(@Id() id: string, @ZBody(outletSchema) b: z.output<typeof outletSchema>, @CurrentActor() a: Actor) { return this.s.saveOutlet(id, b, a); }
  @Delete('outlets/:id') @Can('master.manage') @HttpCode(204) async deleteOutlet(@Id() id: string, @CurrentActor() a: Actor) { await this.s.deleteOutlet(id, a); }
}
@Module({ controllers: [MasterController], providers: [MasterRepository, MasterService] })
export class MasterModule {}
