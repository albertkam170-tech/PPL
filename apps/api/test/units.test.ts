import net from 'node:net';
import { describe, expect, it } from 'vitest';
import { load, CLAM_PORT } from './env';

const at = { pplTypeId: 't', cityId: 'c', regionId: 'r', zoneId: 'z' };
const m = (userId: string, x = {}) => ({ userId, pplTypeId: null, cityId: null, regionId: null, zoneId: null, ...x });
describe('approver mapping', () => {
  it('prefers city, region, zone, then the global one; the type breaks ties', async () => {
    const { bestMapping } = load('ppl/workflow.engine.js');
    const all = [m('any'), m('zone', { zoneId: 'z' }), m('zoneType', { zoneId: 'z', pplTypeId: 't' }), m('region', { regionId: 'r' }), m('city', { cityId: 'c' }), m('other', { cityId: 'x', pplTypeId: 't' })];
    const pick = (n: string[]) => bestMapping(all.filter((x) => !n.includes(x.userId)), at)?.userId;
    expect([pick([]), pick(['city']), pick(['city', 'region']), pick(['city', 'region', 'zoneType']), pick(['city', 'region', 'zoneType', 'zone'])]).toEqual(['city', 'region', 'zoneType', 'zone', 'any']);
    expect(bestMapping([m('w', { zoneId: 'west' })], at)).toBeNull();
  });
});
describe('environment', () => {
  it('refuses unsafe production settings', async () => {
    const { loadEnv } = load('common/env.js');
    expect(() => loadEnv({ ...process.env, NODE_ENV: 'production' })).toThrow(/MALWARE_SCANNER[\s\S]*S3_ENDPOINT[\s\S]*APP_URL[\s\S]*DATABASE_URL[\s\S]*MAIL_PROVIDER/);
    expect(loadEnv({ ...process.env, NODE_ENV: 'production', MALWARE_SCANNER: 'guardduty', S3_ENDPOINT: '', APP_URL: 'https://ppl.example.com', DATABASE_URL: 'postgresql://h/d?sslmode=require&sslaccept=strict', MAIL_PROVIDER: 'ses' }).S3_ENDPOINT).toBeUndefined();
  });
});
describe('file signature', () => {
  it('finds a marker that is split over two chunks and refuses macros', async () => {
    const { SignatureCheck } = load('files/signature.js');
    const run = (ext: string, ...c: (string | Buffer)[]) => { const s = new SignatureCheck(ext); c.forEach((x) => s.write(Buffer.from(x))); return s.finish(); };
    const zip = Buffer.from('504b0304', 'hex');
    expect(run('xlsx', zip, '[Content_Types].xml xl/wor', 'kbook.xml')).toBeNull();
    expect(run('xlsx', zip, '[Content_Types].xml word/document.xml')).toMatch(/not a valid/);
    expect(run('xlsx', zip, '[Content_Types].xml xl/workbook.xml xl/vbaProject.bin')).toMatch(/macros/);
    expect(run('pdf', 'MZ...')).toMatch(/not a valid/);
  });
});
describe('ClamAV client', () => {
  it('sends INSTREAM frames, reads the verdict, and reports a dead server as an error', async () => {
    const srv = net.createServer({ allowHalfOpen: true }, (s) => {
      let b = Buffer.alloc(0);
      s.on('data', (d) => {
        b = Buffer.concat([b, d]);
        if (!b.subarray(-4).equals(Buffer.alloc(4)) || b.length < 14) return;
        let p = 'zINSTREAM\0'.length; let body = '';
        for (let n = b.readUInt32BE(p); n; n = b.readUInt32BE(p)) { body += b.subarray(p + 4, p + 4 + n); p += 4 + n; }
        s.end(body.includes('EVIL') ? 'stream: Test.Evil FOUND\0' : 'stream: OK\0');
      });
    });
    await new Promise<void>((ok) => srv.listen(CLAM_PORT, '127.0.0.1', ok));
    const { createScanner } = load('files/scanner.js');
    const scan = async (...c: string[]) => { const s = createScanner(null as never, 'clamav').open(); for (const x of c) await s.write(Buffer.from(x)); return s.finish(); };
    expect(await scan('hello', ' world')).toEqual({ status: 'CLEAN' });
    expect(await scan('an EV', 'IL file', 'EVIL')).toEqual({ status: 'INFECTED', detail: 'Test.Evil' });
    await new Promise((ok) => srv.close(ok));
    expect((await scan('x')).status).toBe('ERROR');
  });
});
