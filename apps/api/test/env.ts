import { createRequire } from 'node:module';
const nodeRequire = createRequire(__filename);
/** Loads compiled code with Node's own loader, so there is one copy of each module. */
export const load = (path: string) => nodeRequire(`../dist/${path}`);
export const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgresql://ppl:ppl_dev_password@127.0.0.1:5434/ppl_test';
export const S3_PORT = 4569;
export const CLAM_PORT = 33109;
Object.assign(process.env, {
  NODE_ENV: 'test', APP_URL: 'http://localhost:3100', DATABASE_URL: TEST_DB, JWT_SECRET: 'test-secret-test-secret-test-secret-1234', AWS_REGION: 'us-east-1', S3_BUCKET: 'ppl-test',
  S3_ENDPOINT: `http://127.0.0.1:${S3_PORT}`, S3_FORCE_PATH_STYLE: 'true', AWS_ACCESS_KEY_ID: 'S3RVER', AWS_SECRET_ACCESS_KEY: 'S3RVER', MALWARE_SCANNER: 'eicar', MAIL_PROVIDER: 'log', JOBS_ENABLED: 'false', LOGIN_ATTEMPTS_PER_MINUTE: '1000',
  CLAMAV_PORT: String(CLAM_PORT),
});
