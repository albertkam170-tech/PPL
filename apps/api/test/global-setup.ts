import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { S3_PORT, TEST_DB } from './env';
import { seed } from '../prisma/seed';

export default async function setup() {
  if (!/_test(\?|$)/.test(TEST_DB)) throw new Error('The test database name must end in _test: it is wiped');
  const db = new PrismaClient({ datasourceUrl: TEST_DB });
  await db.$executeRawUnsafe('DROP SCHEMA public CASCADE');
  await db.$executeRawUnsafe('CREATE SCHEMA public');
  execFileSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'], { env: { ...process.env, DATABASE_URL: TEST_DB }, stdio: 'pipe' });
  await seed(db, { username: 'admin', password: 'Admin-Password-1' });
  await db.$disconnect();
  const directory = mkdtempSync(join(tmpdir(), 'ppl-s3-'));
  const { startS3 } = await import('../../../scripts/dev-s3.mjs' as string);
  const s3 = await startS3({ port: S3_PORT, directory, bucket: 'ppl-test' });
  return async () => { await s3.close(); rmSync(directory, { recursive: true, force: true }); };
}
