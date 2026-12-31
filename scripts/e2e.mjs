// Browser test of the main journey. Uses its own database (ppl_e2e, wiped on every
// run) and its own S3 emulator. Needs: npm run dev:db, npm run build, and Edge or Chrome.
//   npm run test:e2e            screenshots go to .local/e2e
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { chromium } from 'playwright-core';
import { startS3 } from './dev-s3.mjs';

const root = resolve(fileURLToPath(import.meta.url), '../..');
const DB = 'postgresql://ppl:ppl_dev_password@127.0.0.1:5434/ppl_e2e';
const S3 = 4570, API = 4100, WEB = 3110, PASSWORD = 'Test-Password-1', APP = `http://localhost:${WEB}`;
const shots = join(root, '.local/e2e'); mkdirSync(shots, { recursive: true });
const env = { ...process.env, NODE_ENV: 'development', PORT: String(API), APP_URL: APP, DATABASE_URL: DB, JWT_SECRET: 'e2e-secret-e2e-secret-e2e-secret-123456', AWS_REGION: 'us-east-1', S3_BUCKET: 'ppl-e2e', S3_ENDPOINT: `http://127.0.0.1:${S3}`, S3_FORCE_PATH_STYLE: 'true', AWS_ACCESS_KEY_ID: 'S3RVER', AWS_SECRET_ACCESS_KEY: 'S3RVER', MALWARE_SCANNER: 'eicar', MAIL_PROVIDER: 'log', JOBS_ENABLED: 'true', LOGIN_ATTEMPTS_PER_MINUTE: '1000', SEED_ADMIN_USERNAME: 'admin', SEED_ADMIN_PASSWORD: PASSWORD };
const cleanup = [];
// A waiter that is left behind by an earlier failure must not end the process before the cleanup.
process.on('unhandledRejection', () => undefined);
let failed = false;
const pages = {};
const step = async (name, f) => { const t = Date.now(); await f(); console.log(`ok   ${name} (${Date.now() - t} ms)`); };
const until = async (what, f, ms = 30_000) => { const end = Date.now() + ms; for (;;) { try { const v = await f(); if (v) return v; } catch { /* not yet */ } if (Date.now() > end) throw new Error(`Timed out: ${what}`); await new Promise((r) => setTimeout(r, 200)); } };
const run = (name, args, cwd, extra = {}) => { const p = spawn(process.execPath, args, { cwd, env: { ...env, ...extra }, stdio: ['ignore', 'pipe', 'pipe'] }); let log = ''; p.stdout.on('data', (d) => { log += d; }); p.stderr.on('data', (d) => { log += d; }); cleanup.push(() => { p.kill(); writeFileSync(join(shots, `${name}.log`), log); }); return p; };

try {
  for (const port of [API, WEB]) if (await fetch(`http://127.0.0.1:${port}`).then(() => true, () => false)) throw new Error(`Port ${port} is in use: stop the development server first`);
  // --- database
  const main = new PrismaClient({ datasourceUrl: DB.replace('ppl_e2e', 'ppl') });
  if (!(await main.$queryRaw`SELECT 1 FROM pg_database WHERE datname = 'ppl_e2e'`).length) await main.$executeRawUnsafe('CREATE DATABASE ppl_e2e');
  await main.$disconnect();
  const db = new PrismaClient({ datasourceUrl: DB }); cleanup.push(() => db.$disconnect());
  await db.$executeRawUnsafe('DROP SCHEMA public CASCADE'); await db.$executeRawUnsafe('CREATE SCHEMA public');
  const api = join(root, 'apps/api'), bin = (p) => join(root, 'node_modules', p);
  execFileSync(process.execPath, [bin('prisma/build/index.js'), 'migrate', 'deploy'], { cwd: api, env, stdio: 'pipe' });
  execFileSync(process.execPath, [bin('tsx/dist/cli.mjs'), 'prisma/seed.ts'], { cwd: api, env, stdio: 'pipe' });
  const hash = await bcrypt.hash(PASSWORD, 4);
  const role = Object.fromEntries((await db.role.findMany()).map((r) => [r.code, r.id]));
  const user = {};
  for (const [u, code] of [['ass', 'ASS'], ['asm', 'ASM'], ['rsm', 'RSM'], ['stm', 'SENIOR_TRADE_MARKETING'], ['rtm', 'RTM'], ['hos', 'HOS'], ['ppladmin', 'PPL_ADMIN']]) user[u] = (await db.user.create({ data: { username: u, fullName: `Test ${u.toUpperCase()}`, passwordHash: hash, mustChangePassword: false, roles: { create: { roleId: role[code] } } } })).id;
  await db.zone.create({ data: { name: 'EAST', regions: { create: { name: 'JAWA TENGAH', cities: { create: [{ name: 'SOLO', picArea: { create: { managerId: user.asm, supervisorId: user.ass } } }, { name: 'TEGAL' }] } } } } });
  for (const [r, u] of [['RSM', 'rsm'], ['SENIOR_TRADE_MARKETING', 'stm'], ['RTM', 'rtm'], ['HOS', 'hos']]) await db.pplApproverMapping.create({ data: { roleId: role[r], userId: user[u] } });
  // --- servers
  const dir = mkdtempSync(join(tmpdir(), 'ppl-e2e-'));
  const s3 = await startS3({ port: S3, directory: dir, bucket: 'ppl-e2e' });
  cleanup.push(async () => { await s3.close(); rmSync(dir, { recursive: true, force: true }); });
  run('api', ['dist/main.js'], api);
  run('web', [bin('next/dist/bin/next'), 'start', '-p', String(WEB)], join(root, 'apps/web'), { NODE_ENV: 'production' });
  await until('API', async () => (await fetch(`http://127.0.0.1:${API}/api/v1/health/ready`)).ok);
  await until('web', async () => (await fetch(`${APP}/login`)).ok);
  // --- browser
  const browser = await chromium.launch({ channel: process.env.E2E_BROWSER ?? 'msedge', headless: true }); cleanup.push(() => browser.close());
  const problems = [];
  const as = async (u, password = PASSWORD) => {
    if (pages[u]) return pages[u];
    const c = await browser.newContext({ viewport: { width: 1360, height: 900 }, acceptDownloads: true }); const p = await c.newPage(); p.setDefaultTimeout(10_000);
    p.on('pageerror', (e) => problems.push(`${u} ${p.url()}: ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error' && !/status of (401|422)/.test(m.text())) problems.push(`${u} ${p.url()}: ${m.text()}`); });
    await p.goto(`${APP}/login`); await p.getByLabel('User name or e-mail').fill(u); await p.getByLabel('Password').fill(password); await p.getByRole('button', { name: 'Sign in' }).click();
    await p.waitForURL((x) => !x.pathname.startsWith('/login')); pages[u] = p; return p;
  };
  const shot = (p, name, fullPage = true) => p.screenshot({ path: join(shots, `${name}.png`), fullPage });
  const pdf = (n) => ({ name: n, mimeType: 'application/pdf', buffer: Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.from(n), Buffer.alloc(3000, 65)]) });
  let url;

  await step('a requester fills in the dynamic form and saves a draft', async () => {
    const p = await as('ass');
    await p.goto(`${APP}/ppl/new`); await p.getByRole('button', { name: /Promo \/ Rafaksi/ }).click();
    await p.getByRole('button', { name: 'Save draft' }).click();
    await p.locator('[aria-invalid="true"]').first().waitFor();
    await p.getByLabel('Perihal').fill('Promo akhir tahun Solo'); await p.getByLabel('Kota *', { exact: true }).selectOption({ label: 'SOLO (JAWA TENGAH)' });
    await p.getByRole('button', { name: 'Save draft' }).click(); await p.waitForURL(/\/edit$/); url = p.url().replace(/\/edit$/, '');
  });
  await step('an incomplete PPL is refused with messages next to the fields', async () => {
    const p = await as('ass'); await p.getByRole('button', { name: 'Submit for approval' }).click();
    await p.getByText(/is required|Required/i).first().waitFor(); assert.equal((await db.pplHeader.findFirst()).status, 'DRAFT'); await shot(p, '01-errors');
  });
  await step('the form calculates totals, uploads a document and submits', async () => {
    const p = await as('ass');
    await p.getByLabel('Periode mulai').fill('2026-12-01'); await p.getByLabel('Periode selesai').fill('2026-12-31'); await p.getByLabel('Latar belakang').fill('Penjualan turun'); await p.getByLabel('Tujuan').fill('Menaikkan sell-out');
    await p.getByLabel('Outlet').fill('Toko Contoh'); await p.getByLabel('Brand').selectOption({ label: 'Facetology' }); assert.equal(await p.getByText('Brand is required').count(), 0);
    const fs = await db.pplTemplateField.findMany({ where: { template: { pplType: { code: 'RAFAKSI' } }, section: 'DETAIL', type: { not: 'FORMULA' } }, orderBy: { sortOrder: 'asc' } });
    for (const f of fs) { const el = p.getByLabel(f.label, { exact: false }).first(); if (f.type === 'SELECT') await el.selectOption({ index: 1 }); else if (f.key === 'principalBudget') await el.fill('1500000'); else if (f.key === 'estimatedSales') await el.fill('10000000'); else if (['NUMBER', 'CURRENCY', 'PERCENT'].includes(f.type)) await el.fill('5'); else await el.fill(f.type === 'DATE' ? '2026-12-05' : 'Diskon 10%'); }
    await p.getByText(/Rp\s?1\.500\.000/).first().waitFor();
    await p.locator('[data-testid=file]').setInputFiles(pdf('proposal.pdf')); await p.getByText('proposal.pdf uploaded').waitFor();
    await shot(p, '02-edit');
    await p.getByRole('button', { name: 'Submit for approval' }).click(); await p.waitForURL(url); await p.getByText('In approval').first().waitFor();
  });
  const decide = async (u, button, confirm, comment) => { const p = await as(u); await p.goto(`${APP}/approvals`); await p.getByRole('link', { name: /ORE-RAF-000001/ }).click(); await p.getByRole('button', { name: button, exact: true }).click(); const d = p.getByRole('dialog'); if (comment) await d.getByRole('textbox').fill(comment); await d.getByRole('button', { name: confirm }).click(); await p.getByText('Your decision is recorded').waitFor(); return p; };
  await step('approval, revision request, new document version and resubmission', async () => {
    await shot(await decide('asm', 'Approve', 'Approve'), '03-detail');
    await decide('rsm', 'Request revision', 'Request revision', 'Lengkapi proposal');
    const p = await as('ass'); await p.goto(`${url}/edit`); await p.getByText('Lengkapi proposal').waitFor();
    const chooser = p.waitForEvent('filechooser'); await p.getByRole('button', { name: 'New version of proposal.pdf' }).click(); await (await chooser).setFiles(pdf('proposal-v2.pdf'));
    await p.getByText('proposal-v2.pdf uploaded').waitFor(); await p.getByText(/version 2/).waitFor(); await p.getByText(/version 1 \(earlier\)/).waitFor();
    await p.getByRole('button', { name: 'Submit for approval' }).click(); await p.waitForURL(url);
  });
  const approved = step('all steps approve; the approval PDF is stored and documents are final', async () => {
    for (const u of ['asm', 'rsm', 'stm', 'rtm', 'hos']) await decide(u, 'Approve', 'Approve');
    await until('approval document', () => db.pplAttachment.findFirst({ where: { category: 'approval-document' } }), 90_000);
    const p = await as('ass'); await p.goto(url); await p.getByText('Final', { exact: true }).first().waitFor(); assert.equal(await p.getByRole('button', { name: /^Delete proposal/ }).count(), 0);
    await p.getByRole('button', { name: 'Preview proposal-v2.pdf' }).click(); await p.locator('iframe').waitFor(); await p.getByRole('dialog').getByRole('button', { name: 'Close' }).click(); await p.getByRole('dialog').waitFor({ state: 'hidden' });
    const dl = p.waitForEvent('download'); await p.getByRole('button', { name: 'Download proposal-v2.pdf' }).click(); const f = await dl; assert.equal(f.suggestedFilename(), 'proposal-v2.pdf'); assert.ok(readFileSync(await f.path()).subarray(0, 4).equals(Buffer.from('%PDF')));
    const made = p.waitForEvent('download'); await p.getByRole('button', { name: 'PDF', exact: true }).click(); assert.match((await made).suggestedFilename(), /ORE-RAF-000001.*\.pdf$/); await shot(p, '04-approved');
  });
  // The PDF waits for a job that runs every 30 seconds; the administrator works meanwhile.
  const admin = step('the administrator must change the password, then manages users, forms and workflows', async () => {
    const p = await as('admin'); await p.waitForURL(/change-password/); const pw = p.locator('input[type=password]'); await pw.nth(0).fill(PASSWORD); for (let i = 1; i < await pw.count(); i++) await pw.nth(i).fill('Changed-Password-2'); await p.locator('button[type=submit]').click();
    await p.waitForURL(/login/);
    await p.getByLabel('User name or e-mail').fill('admin'); await p.getByLabel('Password').fill('Changed-Password-2'); await p.getByRole('button', { name: 'Sign in' }).click(); await p.waitForURL(`${APP}/`);
    await p.goto(`${APP}/admin/users`); await p.getByRole('button', { name: 'Add user' }).click(); const d = p.getByRole('dialog'); await d.getByLabel('Full name').fill('Baru'); await d.getByLabel('User name').fill('baru'); await d.getByLabel('Viewer').or(d.getByLabel(/Management/)).first().check(); await d.getByRole('button', { name: 'Save' }).click(); await p.getByText('No password yet').first().waitFor(); await shot(p, '08-users');
    await p.goto(`${APP}/admin/forms`); await p.getByLabel('PPL type').selectOption({ label: 'Promo / Rafaksi' }); await p.getByText('Line fields').waitFor();
    const card = p.locator('form > *', { hasText: 'Header fields' }); await card.getByRole('button', { name: 'Add field' }).click(); await card.getByLabel('Label').last().fill('Kode promo'); await card.getByLabel('Key').last().fill('promoCode'); await p.getByRole('button', { name: 'Save draft' }).click(); await p.getByRole('button', { name: 'Publish version 2' }).click(); await p.getByRole('dialog').getByRole('button', { name: 'Publish' }).click(); await p.getByText('Published', { exact: true }).first().waitFor(); await shot(p, '09-forms');
    await p.goto(`${APP}/admin/workflows`); await p.getByLabel('PPL type').selectOption({ label: 'Promo / Rafaksi' }); await p.getByText('Step 5 (final approval)').waitFor(); await p.getByLabel('Decide within (hours)').first().fill('24'); await p.getByRole('button', { name: 'Save draft' }).click(); await p.getByRole('button', { name: 'Publish version 2' }).click(); await p.getByRole('dialog').getByRole('button', { name: 'Publish' }).click(); await p.getByText('Published', { exact: true }).first().waitFor(); await shot(p, '10-workflows');
    for (const [path, text] of [['master', 'JAWA TENGAH'], ['approvers', 'Test HOS'], ['audit', 'FILE'], ['settings', 'VAT rate']]) { await p.goto(`${APP}/admin/${path}`); await p.getByText(text).first().waitFor(); await shot(p, `11-${path}`, false); }
  });
  await Promise.all([approved, admin]);
  await step('realisation, dashboard and Excel export', async () => {
    const p = await as('ppladmin'); await p.goto(url); await p.getByLabel(/realised cost/).fill('1200000'); await p.getByRole('button', { name: 'Save realisation' }).click(); await p.getByText('Saved').waitFor();
    await p.goto(`${APP}/`); await p.getByText('Cost per month').waitFor(); await p.getByText('80%').first().waitFor(); await p.waitForTimeout(500); await shot(p, '05-dashboard');
    await p.locator('.recharts-bar-rectangle').first().hover(); await shot(p, '06-tooltip', false);
    await p.goto(`${APP}/ppl`); const dl = p.waitForEvent('download'); await p.getByRole('button', { name: 'Excel' }).click(); assert.match((await dl).suggestedFilename(), /\.xlsx$/); await shot(p, '07-list');
  });
  await step('a new request uses the published form; the old one keeps its version', async () => {
    const p = await as('ass'); await p.goto(`${APP}/ppl/new`); await p.getByRole('button', { name: /Promo \/ Rafaksi/ }).click(); await p.getByLabel('Kode promo').waitFor(); await p.goto(url); await p.getByText('Promo akhir tahun Solo').first().waitFor(); assert.equal(await p.getByText('Kode promo').count(), 0);
  });
  await step('the layout fits a phone', async () => {
    const p = await as('ass'); await p.setViewportSize({ width: 390, height: 844 });
    for (const x of ['/', '/ppl', '/ppl/new']) { await p.goto(APP + x); await p.waitForTimeout(500); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${x} scrolls sideways`); await shot(p, `12-phone${x.replace(/\W/g, '-')}`, false); }
  });
  assert.deepEqual(problems, [], 'browser errors');
  console.log('All browser checks passed');
} catch (e) { failed = true; console.error(e); for (const [u, p] of Object.entries(pages)) await p.screenshot({ path: join(shots, `failed-${u}.png`) }).catch(() => undefined); }
 finally { for (const f of cleanup.reverse()) await Promise.resolve(f()).catch(() => undefined); process.exit(failed ? 1 : 0); }
