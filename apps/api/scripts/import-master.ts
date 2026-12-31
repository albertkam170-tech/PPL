/**
 * Imports the area structure and approvers from the two source workbooks.
 *   npm run import:master -- --pic "<PIC AREA.xlsx>" --form "<Form PPL.xlsx>" [--dry-run]
 * A path may also be s3://bucket/key, for the tools container in AWS.
 * Can be run again after an update of the workbooks. People get accounts without a
 * password: an administrator sets one before they can sign in.
 */
import 'dotenv/config';
import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import ExcelJS from 'exceljs';
import { PrismaClient } from '@prisma/client';

const clean = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
/** exceljs throws on .text for an empty merged cell. */
const textOf = (c: ExcelJS.Cell) => (c.value === null || c.value === undefined ? '' : clean(c.text));
const vacant = (v: string) => !v || /VACANT|KOSONG/i.test(v);
const slug = (name: string) => name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '').slice(0, 60);
const properName = (s: string) => s.toLowerCase().replace(/(^|[\s.])([a-z])/g, (_, a, b) => a + b.toUpperCase());

const ROLE_PHRASES: [RegExp, string][] = [
  [/^RTM/, 'RTM'], [/^HOS/, 'HOS'], [/^BRAND ACTIVATION/, 'BRAND_ACTIVATION'],
  [/^MERCHANDISER MANAGER/, 'MD_MANAGER'], [/^SENIOR TRADE MARKETING/, 'SENIOR_TRADE_MARKETING'],
];
export interface Area { manager: string; region: string; supervisor: string; city: string; zone: string }
export interface Approver { role: string; name: string; zone?: string }

export async function readWorkbooks(picPath: string, formPath?: string) {
  const open = async (path: string) => {
    const w = new ExcelJS.Workbook();
    const s3 = /^s3:\/\/([^/]+)\/(.+)$/.exec(path);
    if (s3) {
      const { Body } = await new S3Client({}).send(new GetObjectCommand({ Bucket: s3[1], Key: s3[2] }));
      await w.xlsx.load(Buffer.from(await Body!.transformToByteArray()) as never);
    } else await w.xlsx.readFile(path);
    return w;
  };
  const [pic, form] = await Promise.all([open(picPath), formPath ? open(formPath) : undefined]);
  const main = pic.getWorksheet('PIC AREA');
  const zones = pic.getWorksheet('Sheet1');
  if (!main || !zones) throw new Error('The PIC workbook must have the sheets "PIC AREA" and "Sheet1"');
  const head = (ws: ExcelJS.Worksheet, col: number, want: string) => {
    if (textOf(ws.getRow(1).getCell(col)).toUpperCase() !== want) throw new Error(`${ws.name}: column ${col} should be "${want}"`);
  };
  head(main, 1, 'MANAGER AREA'); head(main, 2, 'REGION'); head(main, 3, 'SUPERVISOR AREA'); head(main, 4, 'KOTA');
  head(zones, 1, 'REGION'); head(zones, 3, 'ZONE');
  const zoneOf = new Map<string, string>();
  zones.eachRow((r, n) => {
    const region = textOf(r.getCell(1)).toUpperCase();
    const zone = textOf(r.getCell(3)).toUpperCase();
    if (n === 1 || !region || !zone) return;
    if (zoneOf.has(region) && zoneOf.get(region) !== zone) throw new Error(`Region ${region} is in two zones`);
    zoneOf.set(region, zone);
  });
  const areas: Area[] = [];
  main.eachRow((r, n) => {
    const [manager, region, supervisor, city] = [1, 2, 3, 4].map((c) => textOf(r.getCell(c)).toUpperCase()) as [string, string, string, string];
    if (n === 1 || !region || !city) return;
    const zone = zoneOf.get(region);
    if (!zone) throw new Error(`Region ${region} has no zone`);
    if (areas.some((a) => a.city === city)) throw new Error(`City ${city} is listed twice`);
    areas.push({ manager, region, supervisor, city, zone });
  });

  const approvers = new Map<string, Approver>();
  const emails = new Set<string>();
  if (form) {
    form.eachSheet((ws) => ws.eachRow((r) => r.eachCell((c) => {
      const t = textOf(c);
      for (const m of t.matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g)) emails.add(m[0].toLowerCase());
      const m = /APPROVAL OLEH (.+?) ?\((.+)\)$/i.exec(t);
      if (!m) return;
      const phrase = m[1]!.toUpperCase();
      const inner = m[2]!.toUpperCase();
      if (phrase.startsWith('RSM')) {
        for (const part of inner.split('/')) {
          const z = /AREA (EAST|WEST)\s*-?\s*(.*)$/.exec(part.trim());
          if (z && !vacant(z[2]!)) approvers.set(`RSM|${z[1]}`, { role: 'RSM', zone: z[1], name: z[2]!.trim() });
        }
        return;
      }
      const role = ROLE_PHRASES.find(([re]) => re.test(phrase))?.[1];
      if (!role || vacant(inner)) return;
      const old = approvers.get(role);
      if (old && old.name !== inner) throw new Error(`The workbook names two people for ${role}: ${old.name} and ${inner}`);
      approvers.set(role, { role, name: inner });
    })));
  }
  return { areas, approvers: [...approvers.values()], emails: [...emails] };
}

export async function importMaster(db: PrismaClient, src: Awaited<ReturnType<typeof readWorkbooks>>) {
  const emailFor = (name: string) => {
    const tokens = new Set(name.toLowerCase().split(/[^a-z]+/));
    const hits = src.emails.filter((e) => e.split('@')[0]!.split('.').length > 1 && e.split('@')[0]!.split('.').every((p) => tokens.has(p)));
    return hits.length === 1 ? hits[0]! : null;
  };
  await db.$transaction(async (tx) => {
    const role = new Map((await tx.role.findMany()).map((r) => [r.code, r.id]));
    if (!role.size) throw new Error('Run the seed first: npm run db:seed');
    const userId = async (name: string, code: string) => {
      const username = slug(name);
      const u = await tx.user.upsert({ where: { username }, update: {}, create: { username, fullName: properName(name), email: emailFor(name) } });
      const key = { userId: u.id, roleId: role.get(code)! };
      await tx.userRole.upsert({ where: { userId_roleId: key }, create: key, update: {} });
      return u.id;
    };
    for (const a of src.areas) {
      const zone = await tx.zone.upsert({ where: { name: a.zone }, create: { name: a.zone }, update: {} });
      const region = await tx.region.upsert({ where: { name: a.region }, create: { name: a.region, zoneId: zone.id }, update: { zoneId: zone.id } });
      const city = await tx.city.upsert({ where: { name: a.city }, create: { name: a.city, regionId: region.id }, update: { regionId: region.id } });
      const data = { managerId: vacant(a.manager) ? null : await userId(a.manager, 'ASM'), supervisorId: vacant(a.supervisor) ? null : await userId(a.supervisor, 'ASS') };
      await tx.picArea.upsert({ where: { cityId: city.id }, create: { cityId: city.id, ...data }, update: data });
    }
    for (const p of src.approvers) {
      const zoneId = p.zone ? (await tx.zone.findUniqueOrThrow({ where: { name: p.zone } })).id : null;
      const uid = await userId(p.name, p.role);
      const where = { roleId: role.get(p.role)!, zoneId, regionId: null, cityId: null, pplTypeId: null };
      const old = await tx.pplApproverMapping.findFirst({ where });
      if (old) await tx.pplApproverMapping.update({ where: { id: old.id }, data: { userId: uid } });
      else await tx.pplApproverMapping.create({ data: { ...where, userId: uid } });
    }
    await tx.auditLog.create({ data: { action: 'MASTER_IMPORT', entity: 'pic_areas', detail: { cities: src.areas.length, approvers: src.approvers.length } } });
  }, { timeout: 60_000 });
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('import-master.ts')) {
  const { values } = parseArgs({ options: { pic: { type: 'string' }, form: { type: 'string' }, 'dry-run': { type: 'boolean' } } });
  // npm runs this inside apps/api; INIT_CWD is where the user typed the command.
  const at = (p: string) => (p.startsWith('s3://') ? p : resolve(process.env.INIT_CWD ?? '.', p));
  (async () => {
    if (!values.pic) throw new Error('Usage: npm run import:master -- --pic "<PIC AREA.xlsx>" --form "<Form PPL.xlsx>" [--dry-run]');
    const src = await readWorkbooks(at(values.pic), values.form ? at(values.form) : undefined);
    const count = (f: (a: Area) => string) => new Set(src.areas.map(f).filter((n) => !vacant(n))).size;
    console.log(`${src.areas.length} cities, ${count((a) => a.region)} regions, ${count((a) => a.manager)} ASM, ${count((a) => a.supervisor)} ASS`);
    console.log(`Cities without ASM: ${src.areas.filter((a) => vacant(a.manager)).length}; without ASS: ${src.areas.filter((a) => vacant(a.supervisor)).length}`);
    for (const a of src.approvers) console.log(`  ${a.role}${a.zone ? ` (${a.zone})` : ''}: ${a.name}`);
    if (values['dry-run']) return console.log('Dry run: nothing was written');
    const db = new PrismaClient();
    try { await importMaster(db, src); console.log('Import complete'); } finally { await db.$disconnect(); }
  })().catch((e) => { console.error((e as Error).message); process.exitCode = 1; });
}
