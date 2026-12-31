// S3-compatible emulator for development and tests ONLY. Production uses Amazon S3.
import S3rver from 's3rver';
import { mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const cors = `<CORSConfiguration><CORSRule><AllowedOrigin>*</AllowedOrigin><AllowedMethod>GET</AllowedMethod><AllowedMethod>PUT</AllowedMethod><AllowedHeader>*</AllowedHeader><ExposeHeader>ETag</ExposeHeader></CORSRule></CORSConfiguration>`;
export async function startS3({ port, directory, bucket }) {
  mkdirSync(directory, { recursive: true });
  const s = new S3rver({ port, address: '127.0.0.1', silent: true, directory, configureBuckets: [{ name: bucket, configs: [cors] }] });
  await s.run();
  return s;
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PPL_S3_PORT ?? 4568);
  await startS3({ port, directory: '.local/s3', bucket: 'ppl-dev' });
  console.log(`S3 emulator on http://127.0.0.1:${port}, bucket ppl-dev (access key and secret: S3RVER)`);
}
