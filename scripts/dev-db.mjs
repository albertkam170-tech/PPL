// Runs a private PostgreSQL cluster for local development in .local/pgdata.
// It needs the PostgreSQL 16 programs only; no service, no Docker.
//   node scripts/dev-db.mjs start | stop
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import net from 'node:net';

const port = Number(process.env.PPL_PG_PORT ?? 5434);
const exe = process.platform === 'win32' ? '.exe' : '';
const candidates = [
  process.env.PG_BIN,
  process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs/postgresql-16.16/pgsql/bin'),
  'C:/Program Files/PostgreSQL/16/bin',
  '/usr/lib/postgresql/16/bin',
].filter(Boolean);
const bin = candidates.find((d) => existsSync(join(d, `initdb${exe}`)));
if (!bin) {
  console.error('PostgreSQL 16 programs not found. Set PG_BIN, or use: docker compose up -d db');
  process.exit(1);
}
const run = (name, args, opts = {}) => {
  const r = spawnSync(join(bin, name + exe), args, { stdio: 'inherit', ...opts });
  if (r.status !== 0) process.exit(r.status ?? 1);
};
const local = resolve('.local');
const data = join(local, 'pgdata');
const up = () => new Promise((ok) => {
  const s = net.connect(port, '127.0.0.1', () => { s.destroy(); ok(true); });
  s.on('error', () => ok(false));
});

if (process.argv[2] === 'stop') {
  run('pg_ctl', ['-D', data, 'stop', '-m', 'fast']);
} else if (await up()) {
  console.log(`PostgreSQL is already listening on ${port}`);
} else {
  if (!existsSync(data)) {
    mkdirSync(local, { recursive: true });
    const pw = join(local, 'pw.txt');
    writeFileSync(pw, 'ppl_dev_password');
    run('initdb', ['-D', data, '-U', 'ppl', '-A', 'scram-sha-256', `--pwfile=${pw}`, '-E', 'UTF8', '--locale=C']);
    rmSync(pw);
  }
  // A hidden console of its own: closing a window or pressing Ctrl+C elsewhere must not reach the database.
  const started = spawnSync(join(bin, `pg_ctl${exe}`), ['-D', data, '-l', join(local, 'postgres.log'), '-o', `-p ${port} -c listen_addresses=127.0.0.1`, '-w', '-t', '30', 'start'],
    { stdio: 'ignore', windowsHide: true, timeout: 40_000 });
  if (!(await up())) { console.error(`PostgreSQL did not start (pg_ctl exit ${started.status}); see .local/postgres.log`); process.exit(1); }
  const env = { ...process.env, PGPASSWORD: 'ppl_dev_password' };
  for (const db of ['ppl', 'ppl_test']) {
    const q = spawnSync(join(bin, `psql${exe}`), ['-h', '127.0.0.1', '-p', port, '-U', 'ppl', '-d', 'postgres', '-tAc', `SELECT 1 FROM pg_database WHERE datname='${db}'`], { env, encoding: 'utf8' });
    if (q.stdout.trim() !== '1') run('createdb', ['-h', '127.0.0.1', '-p', String(port), '-U', 'ppl', db], { env });
  }
  console.log(`PostgreSQL started on 127.0.0.1:${port} (databases ppl and ppl_test)`);
}
