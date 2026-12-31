import { createHash, randomBytes } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { load, TEST_DB } from './env';

const db = new PrismaClient({ datasourceUrl: TEST_DB });
const PASSWORD = 'Test-Password-1';
let app: INestApplication; let base: string;
let FilesService: any; let DocumentsService: any; let NotificationsService: any;
const id: Record<string, string> = {}; // users, cities, types and roles by name
const tok: Record<string, string> = {};

const call = async (who: string | null, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
  const r = await fetch(`${base}${path}`, { method, headers: { ...(who ? { authorization: `Bearer ${tok[who]}` } : {}), ...(body === undefined || body instanceof FormData ? {} : { 'content-type': 'application/json' }), ...headers }, body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body) });
  const text = await r.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, body: json, headers: r.headers, cookie: r.headers.get('set-cookie')?.split(';')[0] ?? '' };
};
const ok = async (...a: Parameters<typeof call>) => { const r = await call(...a); if (r.status >= 300) throw new Error(`${a[1]} ${a[2]} -> ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
const login = (username: string, password = PASSWORD) => call(null, 'POST', '/auth/login', { username, password });

const base1 = { title: 'Uji', background: 'Latar', purpose: 'Tujuan', notes: null, periodStart: '2026-01-01', periodEnd: '2026-12-31' };
const line = (brand: string, amount: number, target = 100) => ({ brandId: id[brand], outletName: 'Toko Uji', data: { storeCount: 1, channel: 'GT', promoPeriod: 'Des', principalMechanism: '10%', estimatedSales: target, principalBudget: amount } });
const rafaksi = (city = 'SOLO', lines = [line('FACETOLOGY', 1_000_000)]) => ({ ...base1, pplTypeId: id.RAFAKSI, cityId: id[city], headerData: {}, lines });
const draft = async (who: string, b: object = rafaksi()) => (await ok(who, 'POST', '/ppl', b)).id as string;
const submitted = async (who = 'ass', b: object = rafaksi()) => { const p = await draft(who, b); await ok(who, 'POST', `/ppl/${p}/submit`); return p; };
const decide = (who: string, p: string, decision = 'APPROVED', comment: string | null = null) => call(who, 'POST', `/ppl/${p}/decision`, { decision, comment });
const approveAll = async (p: string, chain = ['asm', 'rsm', 'stm', 'rtm', 'hos']) => { for (const w of chain) expect((await decide(w, p)).status, w).toBe(204); };

const PDF = (n = 100) => Buffer.concat([Buffer.from('%PDF-1.7\n'), randomBytes(n)]);
const upload = async (who: string, pplId: string, buf: Buffer, x: Record<string, unknown> = {}, sent = buf) => {
  const r = await call(who, 'POST', '/files/uploads', { pplId, category: 'proposal', filename: 'proposal ñ.pdf', mimeType: 'application/pdf', size: buf.length, sha256: createHash('sha256').update(buf).digest('hex'), ...x });
  if (r.status !== 201) return r;
  let parts;
  if (r.body.mode === 'multipart') {
    parts = await Promise.all(r.body.partUrls.map(async (u: string, i: number) => { const p = await fetch(u, { method: 'PUT', body: sent.subarray(i * r.body.partSize, (i + 1) * r.body.partSize) }); expect(p.status).toBe(200); return { partNumber: i + 1, etag: p.headers.get('etag')! }; }));
  } else { const p = await fetch(r.body.url, { method: 'PUT', headers: r.body.headers, body: sent }); if (!p.ok) throw new Error(`S3 ${p.status} ${await p.text()}`); }
  return call(who, 'POST', `/files/uploads/${r.body.fileId}/confirm`, { parts });
};

beforeAll(async () => {
  const [m, f, p, n] = await Promise.all([load('app.js'), load('files/files.service.js'), load('ppl/ppl.module.js'), load('notifications/notifications.service.js')]);
  FilesService = f.FilesService; DocumentsService = p.DocumentsService; NotificationsService = n.NotificationsService;
  app = await m.createApp();
  await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}/api/v1`;

  for (const r of await db.role.findMany()) id[r.code] = r.id;
  for (const t of await db.pplType.findMany()) id[t.code] = t.id;
  for (const b of await db.brand.findMany()) id[b.code] = b.id;
  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  const people = { ass: 'ASS', ass2: 'ASS', asm: 'ASM', asmWest: 'ASM', rsm: 'RSM', rtm: 'RTM', hos: 'HOS', stm: 'SENIOR_TRADE_MARKETING', md: 'MD_MANAGER', pplAdmin: 'PPL_ADMIN', viewer: 'VIEWER' };
  for (const [k, role] of Object.entries(people)) id[k] = (await db.user.create({ data: { username: k.toLowerCase(), fullName: `User ${k}`, email: `${k.toLowerCase()}@example.com`, passwordHash, mustChangePassword: false, roles: { create: { roleId: id[role]! } } } })).id;
  await db.user.update({ where: { username: 'admin' }, data: { mustChangePassword: false, passwordHash } });
  for (const [z, region, city, managerId, supervisorId] of [['EAST', 'JAWA TENGAH', 'SOLO', id.asm, id.ass], ['EAST', 'JAWA TENGAH', 'TEGAL', id.asm, id.ass], ['EAST', 'INDO TIMUR', 'AMBON', null, id.ass2], ['WEST', 'JAWA BARAT', 'BANDUNG', id.asmWest, id.ass2]] as const) {
    const zone = await db.zone.upsert({ where: { name: z }, create: { name: z }, update: {} });
    const r = await db.region.upsert({ where: { name: region }, create: { name: region, zoneId: zone.id }, update: {} });
    id[z] = zone.id; id[region] = r.id;
    id[city] = (await db.city.create({ data: { name: city, regionId: r.id, picArea: { create: { managerId, supervisorId } } } })).id;
  }
  for (const [role, user, zoneId] of [['RSM', 'rsm', id.EAST], ['RTM', 'rtm'], ['HOS', 'hos'], ['SENIOR_TRADE_MARKETING', 'stm'], ['MD_MANAGER', 'md']] as const) await db.pplApproverMapping.create({ data: { roleId: id[role]!, userId: id[user]!, zoneId } });
  for (const k of [...Object.keys(people), 'admin']) tok[k] = (await login(k)).body.accessToken;
});
afterAll(async () => { await app?.close(); await db.$disconnect(); });

describe('authentication', () => {
  it('never puts the refresh token in the body, rotates it, and ends the family when one is reused', async () => {
    const a = await login('viewer');
    expect(a.status).toBe(200);
    expect(JSON.stringify(a.body)).not.toMatch(/refresh/i);
    expect(a.headers.get('set-cookie')).toMatch(/HttpOnly.*SameSite=Strict/);
    const b = await call(null, 'POST', '/auth/refresh', undefined, { cookie: a.cookie });
    expect(b.status).toBe(200);
    expect((await call(null, 'POST', '/auth/refresh', undefined, { cookie: a.cookie })).status).toBe(401);
    expect((await call(null, 'POST', '/auth/refresh', undefined, { cookie: b.cookie })).status).toBe(401);
  });
  it('locks after five failures, also for the right password', async () => {
    await db.user.create({ data: { username: 'locky', fullName: 'Locky', passwordHash: await bcrypt.hash(PASSWORD, 4), mustChangePassword: false } });
    for (let i = 0; i < 5; i++) expect((await login('locky', 'wrong')).status).toBe(401);
    expect((await login('locky')).status).toBe(401);
  });
  it('requires a password change first, and an account without a password cannot sign in', async () => {
    await ok('admin', 'POST', '/users', { username: 'fresh', fullName: 'Fresh', email: '', roleIds: [id.ASS] });
    expect((await login('fresh', '')).status).toBe(422);
    expect((await login('fresh', 'null')).status).toBe(401);
    const u = await db.user.findUniqueOrThrow({ where: { username: 'fresh' } });
    await ok('admin', 'POST', `/users/${u.id}/password`, { password: 'Temporary-Pass-1' });
    tok.fresh = (await login('fresh', 'Temporary-Pass-1')).body.accessToken;
    expect((await call('fresh', 'GET', '/ppl')).status).toBe(403);
    await ok('fresh', 'POST', '/auth/change-password', { currentPassword: 'Temporary-Pass-1', newPassword: 'Permanent-Pass-1' });
    expect((await call('fresh', 'GET', '/ppl')).status).toBe(200);
    // Disabling the account stops the access token at once.
    await ok('admin', 'PUT', `/users/${u.id}`, { username: 'fresh', fullName: 'Fresh', email: '', isActive: false, roleIds: [id.ASS] });
    expect((await call('fresh', 'GET', '/ppl')).status).toBe(401);
  });
  it('enforces permissions', async () => {
    for (const [who, method, path, body] of [['ass', 'GET', '/users'], ['ass', 'GET', '/audit-logs'], ['viewer', 'POST', '/ppl', rafaksi()], ['ass', 'GET', '/ppl/inbox'], ['rtm', 'PUT', '/settings', {}], ['asm', 'GET', '/approver-mappings']] as const) expect((await call(who, method, path, body)).status, path).toBe(403);
    expect((await call(null, 'GET', '/ppl')).status).toBe(401);
  });
});

describe('PPL content', () => {
  it('numbers requests without duplicates under concurrency', async () => {
    const all = await Promise.all(Array.from({ length: 12 }, () => ok('ass', 'POST', '/ppl', rafaksi())));
    expect(new Set(all.map((p) => p.pplNumber)).size).toBe(12);
    expect(all[0].pplNumber).toMatch(/^ORE-RAF-\d{6}$/);
  });
  it('calculates formulas, VAT, budgets per brand and cost ratio on the server', async () => {
    const d = (brand: string, fee: number) => ({ brandId: id[brand], outletName: 'ASHROFUL', data: { storeCount: 6, channel: 'MT', products: 'x', skuCount: 5, listingFee: fee, totalExcl: 1, firstPo: 1, salesPerMonth: 10_000_000 } });
    const p = await ok('ass', 'GET', `/ppl/${await draft('ass', { ...base1, pplTypeId: id.LISTING_NOO, cityId: id.SOLO, lines: [d('FACETOLOGY', 250_000), d('SCORA', 100_000)] })}`);
    expect([p.amount, p.vatAmount, p.totalAmount, p.targetSales, p.costRatio].map(Number)).toEqual([1_750_000, 192_500, 1_942_500, 20_000_000, 0.0875]);
    expect(p.details[0].data).toMatchObject({ totalExcl: 1_250_000, totalIncl: 1_387_500 });
    expect(p.budgets.map((b: any) => [b.brand.code, Number(b.totalAmount)])).toEqual([['FACETOLOGY', 1_387_500], ['SCORA', 555_000]]);
  });
  it('allows only own cities, same-region lines and valid values', async () => {
    expect((await call('ass', 'POST', '/ppl', rafaksi('BANDUNG'))).body.errors[0].path).toBe('cityId');
    expect((await call('ass', 'POST', '/ppl', rafaksi('SOLO', [{ ...line('SCORA', 1), cityId: id.BANDUNG } as any]))).body.errors[0].path).toBe('lines.0.cityId');
    expect((await call('ass', 'POST', '/ppl', rafaksi('SOLO', [line('SCORA', -5)]))).body.errors[0].path).toBe('lines.0.data.principalBudget');
    expect((await call('ass', 'POST', '/ppl', { ...rafaksi(), periodEnd: '2025-01-01' })).status).toBe(422);
  });
  it('saves an incomplete draft but refuses to submit it', async () => {
    const p = await draft('ass', { title: 'Baru mulai', cityId: id.SOLO, pplTypeId: id.RAFAKSI });
    const r = await call('ass', 'POST', `/ppl/${p}/submit`);
    expect(r.status).toBe(422);
    expect(r.body.errors.map((e: any) => e.path)).toEqual(expect.arrayContaining(['background', 'purpose', 'periodStart', 'lines']));
  });
  it('detects a stale edit', async () => {
    const { pplTypeId: _t, ...b } = rafaksi();
    const p = await draft('ass');
    expect((await ok('ass', 'PUT', `/ppl/${p}`, { ...b, title: 'A', lockVersion: 0 })).lockVersion).toBe(1);
    expect((await call('ass', 'PUT', `/ppl/${p}`, { ...b, title: 'B', lockVersion: 0 })).body.code).toBe('STALE');
  });
});

describe('approval workflow', () => {
  it('follows the workbook order and lets only the current approver decide', async () => {
    const p = await submitted();
    expect((await decide('rsm', p)).status).toBe(403);
    expect((await ok('asm', 'GET', '/ppl/inbox?pageSize=100')).items.map((x: any) => x.id)).toContain(p);
    await approveAll(p);
    const full = await ok('ass', 'GET', `/ppl/${p}`);
    expect(full.status).toBe('APPROVED');
    expect(full.instances[0].steps.map((s: any) => s.status)).toEqual(Array(5).fill('APPROVED'));
    expect(Number(full.budgets[0].approvedAmount)).toBe(1_000_000);
    expect((await decide('hos', p)).status).toBe(409);
  });
  it('accepts exactly one of two simultaneous decisions', async () => {
    const p = await submitted();
    expect((await Promise.all([decide('asm', p), decide('asm', p)])).map((r) => r.status).sort()).toEqual([204, 403]);
    expect(await db.pplApproval.count({ where: { pplId: p } })).toBe(1);
  });
  it('returns for revision with a reason, keeps the old version, and restarts from the first step', async () => {
    const p = await submitted();
    await decide('asm', p);
    expect((await decide('rsm', p, 'REVISION')).status).toBe(422);
    expect((await decide('rsm', p, 'REVISION', 'Biaya terlalu tinggi')).status).toBe(204);
    const cur = await ok('ass', 'GET', `/ppl/${p}`);
    expect(cur.status).toBe('REVISION_REQUIRED');
    const { pplTypeId: _t, ...b } = rafaksi('SOLO', [line('FACETOLOGY', 700_000)]);
    await ok('ass', 'PUT', `/ppl/${p}`, { ...b, lockVersion: cur.lockVersion });
    await ok('ass', 'POST', `/ppl/${p}/submit`);
    expect((await ok('asm', 'GET', `/ppl/${p}`)).can.decide).toBe(true);
    const [r0, r1] = await Promise.all([0, 1].map((n) => ok('ass', 'GET', `/ppl/${p}/revisions/${n}`)));
    expect([r0.snapshot.totalAmount, r1.snapshot.totalAmount]).toEqual(['1000000', '700000']);
  });
  it('rejects, and cancels, for good', async () => {
    const p = await submitted();
    expect((await decide('asm', p, 'REJECTED', 'Tidak sesuai')).status).toBe(204);
    expect((await call('ass', 'POST', `/ppl/${p}/submit`)).status).toBe(409);
    const q = await submitted();
    await ok('ass', 'POST', `/ppl/${q}/cancel`, { reason: 'Batal' });
    expect((await decide('asm', q)).status).toBe(409);
  });
  it('skips a vacant regional post and the requester\'s own step, and records why', async () => {
    const steps = async (p: string, who: string) => (await ok(who, 'GET', `/ppl/${p}`)).instances[0].steps.map((s: any) => [s.status, s.skipReason]);
    expect((await steps(await submitted('ass2', rafaksi('AMBON')), 'ass2')).slice(0, 2)).toEqual([['SKIPPED', 'The position is vacant'], ['PENDING', null]]);
    expect((await steps(await submitted('ass2', rafaksi('BANDUNG')), 'ass2')).slice(0, 3)).toEqual([['PENDING', null], ['SKIPPED', 'The position is vacant'], ['WAITING', null]]);
    expect((await steps(await submitted('asm', rafaksi()), 'asm'))[0]).toEqual(['SKIPPED', 'The requester holds this position']);
  });
  it('never skips head office: a missing approver blocks the submission', async () => {
    await db.user.update({ where: { id: id.stm }, data: { isActive: false } });
    const p = await draft('ass');
    const r = await call('ass', 'POST', `/ppl/${p}/submit`);
    expect(r.body.code).toBe('NO_APPROVER');
    expect((await db.pplHeader.findUniqueOrThrow({ where: { id: p } })).status).toBe('DRAFT');
    await db.user.update({ where: { id: id.stm }, data: { isActive: true } });
  });
  it('lets an administrator reassign an open step, but not to the requester', async () => {
    const p = await submitted();
    const st = (await ok('admin', 'GET', `/ppl/${p}`)).instances[0].steps[0].id;
    expect((await call('admin', 'PATCH', `/ppl/steps/${st}/approver`, { userId: id.ass })).status).toBe(400);
    await ok('admin', 'PATCH', `/ppl/steps/${st}/approver`, { userId: id.rtm });
    expect((await decide('asm', p)).status).toBe(403);
    expect((await decide('rtm', p)).status).toBe(204);
  });
  it('hides requests from other areas and drafts from managers', async () => {
    const p = await submitted();
    for (const w of ['ass2', 'asmWest']) expect((await call(w, 'GET', `/ppl/${p}`)).status, w).toBe(404);
    expect((await call('viewer', 'GET', `/ppl/${p}`)).status).toBe(200);
    expect((await call('asm', 'GET', `/ppl/${await draft('ass')}`)).status).toBe(404);
  });
});

describe('documents', () => {
  it('uploads directly to S3 under the structured key, previews, versions and restores', async () => {
    const p = await draft('ass'); const buf = PDF();
    const v1 = await upload('ass', p, buf);
    expect(v1.status).toBe(201);
    const f = (await db.pplAttachment.findUniqueOrThrow({ where: { id: v1.body.id }, include: { file: true, ppl: true } }));
    expect(f.file.objectKey).toMatch(new RegExp(`^ppl/\\d{4}/RAFAKSI/${f.ppl.pplNumber}/proposal/[0-9a-f-]{36}\\.pdf$`));
    const u = await ok('ass', 'GET', `/files/attachments/${v1.body.id}/url?inline=true`);
    const got = await fetch(u.url);
    expect(Buffer.from(await got.arrayBuffer()).equals(buf)).toBe(true);
    expect(got.headers.get('content-disposition')).toMatch(/^inline;.*filename\*=UTF-8''proposal%20%C3%B1\.pdf/);
    const v2 = await upload('ass', p, PDF(), { replacesAttachmentId: v1.body.id });
    expect(v2.body.version).toBe(2);
    expect((await upload('ass', p, PDF(), { replacesAttachmentId: v1.body.id })).body.code).toBe('OLD_VERSION');
    await ok('ass', 'DELETE', `/files/attachments/${v2.body.id}`);
    expect((await db.pplAttachment.findUniqueOrThrow({ where: { id: v1.body.id } })).isCurrent).toBe(true);
    expect((await call('ass2', 'GET', `/files/attachments/${v1.body.id}/url`)).status).toBe(404);
  });
  it('uploads a large file in parts', async () => {
    const p = await draft('ass'); const buf = PDF(17 * 1024 * 1024);
    const r = await upload('ass', p, buf);
    expect(r.status).toBe(201);
    const { url } = await ok('ass', 'GET', `/files/attachments/${r.body.id}/url`);
    expect(createHash('sha256').update(Buffer.from(await (await fetch(url)).arrayBuffer())).digest('hex')).toBe(createHash('sha256').update(buf).digest('hex'));
  });
  it('refuses malware, disguised files, changed bytes, wrong types and oversize, and leaves nothing behind', async () => {
    const p = await draft('ass');
    const eicar = Buffer.concat([PDF(), Buffer.from('$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*')]);
    expect((await upload('ass', p, eicar)).body.message).toMatch(/Malware/);
    expect((await upload('ass', p, Buffer.from('MZ this is a program'))).body.message).toMatch(/not a valid \.pdf/);
    const good = PDF(); const bad = Buffer.from(good); bad[20]! ^= 1;
    expect((await upload('ass', p, good, {}, bad)).body.message).toMatch(/checksum/);
    expect((await upload('ass', p, PDF(), { filename: 'x.exe' })).status).toBe(422);
    expect((await upload('ass', p, PDF(), { filename: 'x.png' })).status).toBe(422);
    expect((await upload('ass', p, PDF(), { size: 26 * 1024 * 1024 })).body.errors[0].path).toBe('size');
    const files = await db.fileObject.findMany({ where: { pplId: p } });
    expect(files.map((f) => f.status)).toEqual(['REJECTED', 'REJECTED', 'REJECTED']);
    const s3 = (app.get(FilesService) as any).s3;
    for (const f of files) await expect(s3.headObject(f.objectKey)).rejects.toThrow();
    expect(await db.pplAttachment.count({ where: { pplId: p } })).toBe(0);
  });
  it('removes an upload that was never confirmed', async () => {
    const p = await draft('ass'); const b = PDF();
    const r = await ok('ass', 'POST', '/files/uploads', { pplId: p, category: 'proposal', filename: 'a.pdf', mimeType: 'application/pdf', size: b.length, sha256: createHash('sha256').update(b).digest('hex') });
    expect((await call('ass', 'POST', `/files/uploads/${r.fileId}/confirm`, {})).body.code).toBe('NOT_UPLOADED');
    expect((await fetch(r.url, { method: 'PUT', headers: r.headers, body: b })).status).toBe(200);
    const svc = app.get(FilesService) as any;
    await svc.cleanOrphans(new Date(Date.now() + 2 * 3_600_000));
    const f = await db.fileObject.findUniqueOrThrow({ where: { id: r.fileId } });
    expect(f.status).toBe('EXPIRED');
    await expect(svc.s3.headObject(f.objectKey)).rejects.toThrow();
    expect((await call('ass', 'POST', `/files/uploads/${r.fileId}/confirm`, {})).status).toBe(409);
  });
  it('requires the SKP for a BA request', async () => {
    const p = await draft('ass', { ...base1, pplTypeId: id.BA, cityId: id.SOLO, lines: [{ brandId: id.MIXED, outletName: 'Elisha', data: { justification: 'x', targetSales: 60_000_000, placement: 'y', salary: 3_243_969 } }] });
    expect((await call('ass', 'POST', `/ppl/${p}/submit`)).body.errors[0].message).toMatch(/SKP/);
    expect((await upload('ass', p, PDF(), { category: 'skp' })).status).toBe(201);
    await ok('ass', 'POST', `/ppl/${p}/submit`);
    await approveAll(p, ['asm', 'rsm', 'md', 'hos']);
  });
  it('makes an approved PPL immutable, files the signed-off PDF once, and allows only claim documents', async () => {
    const p = await draft('ass'); const a = (await upload('ass', p, PDF())).body.id;
    await ok('ass', 'POST', `/ppl/${p}/submit`);
    expect((await upload('ass', p, PDF())).status).toBe(403);
    await approveAll(p);
    expect((await call('ass', 'DELETE', `/files/attachments/${a}`)).body.code).toBe('LOCKED');
    expect((await upload('ass', p, PDF(), { replacesAttachmentId: a })).status).toBe(403);
    // Also when someone goes around the application:
    await expect(db.pplAttachment.update({ where: { id: a }, data: { category: 'x' } })).rejects.toThrow(/locked/);
    await expect(db.pplHeader.update({ where: { id: p }, data: { title: 'x' } })).rejects.toThrow(/cannot change/);
    await expect(db.pplDetail.deleteMany({ where: { pplId: p } })).rejects.toThrow(/cannot change/);
    await expect(db.pplApproval.deleteMany({ where: { pplId: p } })).rejects.toThrow(/append-only/);
    await expect(db.auditLog.deleteMany({})).rejects.toThrow(/append-only/);
    const docs = app.get(DocumentsService) as any;
    await docs.storeApprovalDocuments(); await docs.storeApprovalDocuments();
    const signed = await db.pplAttachment.findMany({ where: { pplId: p, category: 'approval-document' }, include: { file: true } });
    expect(signed).toHaveLength(1);
    const { url } = await ok('ass', 'GET', `/files/attachments/${signed[0]!.id}/url`);
    expect(Buffer.from(await (await fetch(url)).arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-');
    expect((await upload('ass', p, PDF(), { category: 'invoice' })).status).toBe(201);
    const { budgets } = await ok('pplAdmin', 'GET', `/ppl/${p}`);
    await ok('pplAdmin', 'PUT', `/ppl/${p}/realisation`, { hoRemarks: 'Klaim lengkap', budgets: [{ id: budgets[0].id, actualAmount: 900_000 }] });
    expect((await call('ass', 'PUT', `/ppl/${p}/realisation`, { hoRemarks: '', budgets: [] })).status).toBe(403);
    const actions = (await db.auditLog.findMany({ where: { OR: [{ entityId: p }, { detail: { path: ['pplId'], equals: p } }] } })).map((x) => x.action);
    expect(actions).toEqual(expect.arrayContaining(['PPL_CREATE', 'FILE_UPLOAD', 'PPL_SUBMIT', 'PPL_APPROVED', 'FILE_DOWNLOAD', 'PPL_REALISATION']));
  });
});

describe('configuration', () => {
  it('versions forms: an open PPL keeps the form it started with', async () => {
    const old = await draft('ass', { ...base1, pplTypeId: id.SAMPLE, cityId: id.SOLO, lines: [{ brandId: id.SCORA, data: { sku: 'SIT-1', itemName: 'Serum', qty: 2, het: 24_500 } }] });
    const f = await ok('admin', 'GET', `/ppl-types/${id.SAMPLE}/form`);
    const body = { name: 'v2', sections: f.sections, claimTerms: [], requiredAttachments: [], fields: [...f.fields.map(({ sortOrder: _s, ...x }: any) => x), { key: 'receiver', label: 'Penerima', section: 'HEADER', type: 'TEXT', required: true }] };
    expect((await call('admin', 'PUT', `/ppl-types/${id.SAMPLE}/templates/draft`, { ...body, fields: body.fields.map((x: any) => (x.key === 'totalHet' ? { ...x, formula: 'qty*nope' } : x)) })).status).toBe(422);
    const d = await ok('admin', 'PUT', `/ppl-types/${id.SAMPLE}/templates/draft`, body);
    expect(d.version).toBe(2);
    await ok('admin', 'POST', `/templates/${d.id}/publish`);
    await ok('ass', 'POST', `/ppl/${old}/submit`); // still version 1
    const fresh = await draft('ass', { ...base1, pplTypeId: id.SAMPLE, cityId: id.SOLO, lines: [{ brandId: id.SCORA, data: { sku: 'SIT-1', itemName: 'Serum', qty: 2, het: 24_500 } }] });
    expect((await call('ass', 'POST', `/ppl/${fresh}/submit`)).body.errors[0].path).toBe('headerData.receiver');
  });
  it('changes a workflow with an amount threshold without touching running requests', async () => {
    const running = await submitted('ass', { ...rafaksi(), pplTypeId: id.SPONSORSHIP });
    const s = (role: string, x = {}) => ({ name: role, roleId: id[role], approverSource: 'MAPPING', vacantPolicy: 'BLOCK', slaHours: 24, ...x });
    expect((await call('admin', 'PUT', `/ppl-types/${id.SPONSORSHIP}/workflow/draft`, { steps: [s('HOS', { minAmount: 5 })] })).status).toBe(422);
    const v = await ok('admin', 'PUT', `/ppl-types/${id.SPONSORSHIP}/workflow/draft`, { steps: [s('RTM', { minAmount: 5_000_000 }), s('HOS')] });
    await ok('admin', 'POST', `/workflow-versions/${v.id}/publish`);
    const names = async (p: string) => (await ok('ass', 'GET', `/ppl/${p}`)).instances[0].steps.map((x: any) => x.name);
    expect(await names(running)).toHaveLength(5);
    expect(await names(await submitted('ass', { ...rafaksi(), pplTypeId: id.SPONSORSHIP }))).toEqual(['HOS']);
    expect(await names(await submitted('ass', { ...rafaksi('SOLO', [line('SCORA', 6_000_000)]), pplTypeId: id.SPONSORSHIP }))).toEqual(['RTM', 'HOS']);
  });
  it('imports outlets all or nothing', async () => {
    const send = async (rows: string[][]) => { const wb = new ExcelJS.Workbook(); wb.addWorksheet('x').addRows([['KODE', 'NAMA', 'KOTA', 'MT/GT', 'PKP'], ...rows]); const fd = new FormData(); fd.append('file', new Blob([await wb.xlsx.writeBuffer()]), 'o.xlsx'); return call('admin', 'POST', '/master/outlets/import', fd); };
    expect((await send([['A1', 'Satu', 'SOLO', 'GT', 'YA'], ['A2', 'Dua', 'ATLANTIS', '', '']])).body.errors).toEqual([{ path: 'Row 3', message: 'Unknown city "ATLANTIS"' }]);
    expect(await db.outlet.count()).toBe(0);
    expect((await send([['A1', 'Satu', 'SOLO', 'GT', 'YA'], ['A2', 'Dua', 'tegal', 'MT', '']])).body.imported).toBe(2);
    const o = (await ok('ass', 'GET', '/master/outlets?search=satu')).items[0];
    const p = await ok('ass', 'GET', `/ppl/${await draft('ass', rafaksi('SOLO', [{ ...line('SCORA', 1), outletId: o.id } as any]))}`);
    expect(p.details[0]).toMatchObject({ outletName: 'Satu', outlet: { code: 'A1' } });
  });
});

describe('reports, notifications and output', () => {
  it('adds up without double counting PPLs that have several brands', async () => {
    const p = await submitted('ass', rafaksi('TEGAL', [line('FACETOLOGY', 3_000_000), line('SCORA', 2_000_000)]));
    await approveAll(p);
    const d = await ok('viewer', 'GET', `/reports/dashboard?cityId=${id.TEGAL}`);
    expect(d.approved).toEqual({ count: 1, budget: 5_000_000, actual: 0 });
    expect(d.byType).toEqual([{ name: 'Promo / Rafaksi', count: 1, proposed: 5_000_000, approved: 5_000_000, actual: 0 }]);
    expect(d.byBrand.map((b: any) => [b.name, b.approved])).toEqual([['Facetology', 3_000_000], ['Scora', 2_000_000]]);
    expect((await ok('asmWest', 'GET', `/reports/dashboard?cityId=${id.TEGAL}`)).byType).toEqual([]);
  });
  it('notifies the next approver and the requester, sends the mail once, and reminds', async () => {
    const p = await submitted();
    const n = async (u: string, type: string) => db.pplNotification.count({ where: { userId: id[u], pplId: p, type } });
    expect([await n('asm', 'APPROVAL_REQUEST'), await n('rsm', 'APPROVAL_REQUEST')]).toEqual([1, 0]);
    await decide('asm', p, 'REJECTED', 'x');
    expect(await n('ass', 'PPL_REJECTED')).toBe(1);
    const svc = app.get(NotificationsService) as any;
    for (let i = 0; i < 10 && (await db.pplNotification.count({ where: { emailStatus: 'PENDING' } })); i++) await svc.sendPending();
    expect(await db.pplNotification.groupBy({ by: ['emailStatus', 'emailAttempts'], where: { pplId: p } })).toEqual([{ emailStatus: 'SENT', emailAttempts: 1 }]);
    const q = await submitted();
    const later = new Date(Date.now() + 25 * 3_600_000);
    expect(await svc.remindApprovers(later)).toBeGreaterThan(0);
    expect(await svc.remindApprovers(later)).toBe(0);
    expect(await db.pplNotification.count({ where: { pplId: q, type: 'REMINDER', userId: id.asm } })).toBe(1);
  });
  it('exports Excel limited to what the user may see, and makes a PDF', async () => {
    const get = (who: string, path: string) => fetch(`${base}${path}`, { headers: { authorization: `Bearer ${tok[who]}` } });
    const r = await get('asmWest', '/ppl/export');
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await r.arrayBuffer());
    const cities = new Set<string>(); wb.getWorksheet('PPL')!.eachRow((x, i) => { if (i > 1) cities.add(String(x.getCell(8).value)); });
    expect([...cities]).toEqual(['BANDUNG']);
    const pdf = await get('ass', `/ppl/${await submitted()}/pdf`);
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
  });
  it('reports readiness of PostgreSQL and S3', async () => { expect(await ok(null, 'GET', '/health/ready')).toEqual({ status: 'ok', database: 'ok', storage: 'ok' }); });
});
