import 'dotenv/config';
import { z } from 'zod';

const blank = (v: unknown) => (v === '' ? undefined : v);
const opt = z.preprocess(blank, z.string().optional());
const int = (d: number) => z.preprocess(blank, z.coerce.number().int().positive().default(d));
const bool = (d: boolean) => z.preprocess(blank, z.enum(['true', 'false']).default(d ? 'true' : 'false')).transform((v) => v === 'true');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  PORT: int(4100),
  APP_URL: z.url(),
  DATABASE_URL: z.string().startsWith('postgres'),
  JWT_SECRET: z.string().min(32, 'must have at least 32 characters'),
  ACCESS_TOKEN_MINUTES: int(15), REFRESH_TOKEN_DAYS: int(7),
  AWS_REGION: z.string().min(1), S3_BUCKET: z.string().min(3),
  S3_ENDPOINT: opt, S3_FORCE_PATH_STYLE: bool(false),
  UPLOAD_URL_SECONDS: int(900), DOWNLOAD_URL_SECONDS: int(120), MULTIPART_THRESHOLD_MB: int(10),
  MALWARE_SCANNER: z.enum(['guardduty', 'clamav', 'eicar']), CLAMAV_HOST: z.string().default('127.0.0.1'), CLAMAV_PORT: int(3310),
  MAIL_PROVIDER: z.enum(['log', 'ses', 'smtp']).default('log'), MAIL_FROM: z.string().default('PPL System <no-reply@example.com>'),
  SMTP_HOST: opt, SMTP_PORT: int(587), SMTP_USER: opt, SMTP_PASSWORD: opt,
  JOBS_ENABLED: bool(true), LOGIN_ATTEMPTS_PER_MINUTE: int(30),
}).superRefine((e, c) => {
  if (e.NODE_ENV !== 'staging' && e.NODE_ENV !== 'production') return;
  const bad = (path: string, message: string) => c.addIssue({ code: 'custom', path: [path], message });
  if (e.MALWARE_SCANNER === 'eicar') bad('MALWARE_SCANNER', 'must be guardduty or clamav outside development');
  if (e.S3_ENDPOINT) bad('S3_ENDPOINT', 'must be empty outside development: files belong in Amazon S3');
  if (!e.APP_URL.startsWith('https://')) bad('APP_URL', 'must use https outside development');
  // Prisma knows no verify-full: it checks the server certificate only with sslaccept=strict.
  if (!/[?&]sslmode=require(&|$)/.test(e.DATABASE_URL) || !/[?&]sslaccept=strict(&|$)/.test(e.DATABASE_URL)) bad('DATABASE_URL', 'must set sslmode=require&sslaccept=strict outside development');
  if (e.MAIL_PROVIDER === 'log') bad('MAIL_PROVIDER', 'must be ses or smtp outside development');
});
export type Env = z.output<typeof schema>;

export function loadEnv(src: NodeJS.ProcessEnv = process.env): Env {
  const r = schema.safeParse(src);
  if (!r.success) throw new Error(`Invalid environment:\n${r.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n')}`);
  return r.data;
}
export const env = loadEnv();
export const isDeployed = env.NODE_ENV === 'staging' || env.NODE_ENV === 'production';
