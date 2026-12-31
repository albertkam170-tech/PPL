import { Injectable } from '@nestjs/common';
import {
  AbortMultipartUploadCommand, CompleteMultipartUploadCommand, CreateMultipartUploadCommand, DeleteObjectCommand, GetObjectCommand,
  GetObjectTaggingCommand, HeadBucketCommand, HeadObjectCommand, PutObjectCommand, S3Client, UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { Readable } from 'node:stream';
import { env } from '../common/env';

export const PART_SIZE = 8 * 1024 * 1024;
const b64 = (hex: string) => Buffer.from(hex, 'hex').toString('base64');
export const isMissing = (e: unknown) => ['NotFound', 'NoSuchKey', 'NoSuchUpload'].includes((e as { name?: string })?.name ?? '');

/** The only class that talks to S3. Credentials come from the default AWS chain (IAM role on ECS). */
@Injectable()
export class S3Service {
  readonly bucket = env.S3_BUCKET;
  private readonly s3 = new S3Client({
    region: env.AWS_REGION, endpoint: env.S3_ENDPOINT, forcePathStyle: env.S3_FORCE_PATH_STYLE,
    requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED',
  });
  private readonly at = (Key: string) => ({ Bucket: this.bucket, Key });

  async uploadObject(key: string, body: Buffer, contentType: string, sha256: string, metadata: Record<string, string> = {}) {
    const r = await this.s3.send(new PutObjectCommand({ ...this.at(key), Body: body, ContentType: contentType, ChecksumSHA256: b64(sha256), Metadata: { sha256, ...metadata } }));
    return r.VersionId ?? null;
  }
  async getObject(key: string): Promise<Readable> { return (await this.s3.send(new GetObjectCommand(this.at(key)))).Body as Readable; }
  headObject(key: string) { return this.s3.send(new HeadObjectCommand(this.at(key))); }
  async deleteObject(key: string) { await this.s3.send(new DeleteObjectCommand(this.at(key))); }
  headBucket() { return this.s3.send(new HeadBucketCommand({ Bucket: this.bucket })); }
  async tags(key: string) { return Object.fromEntries(((await this.s3.send(new GetObjectTaggingCommand(this.at(key)))).TagSet ?? []).map((t) => [t.Key, t.Value])); }

  /** Type, length and SHA-256 are part of the signature: S3 refuses any other content. */
  async presignUpload(key: string, f: { mimeType: string; size: number; sha256: string }) {
    const headers = { 'content-type': f.mimeType, 'x-amz-checksum-sha256': b64(f.sha256) };
    const url = await getSignedUrl(this.s3, new PutObjectCommand({ ...this.at(key), ContentType: f.mimeType, ContentLength: f.size, ChecksumSHA256: b64(f.sha256) }), {
      expiresIn: env.UPLOAD_URL_SECONDS, signableHeaders: new Set(['content-type', 'content-length', 'host', 'x-amz-checksum-sha256']), unhoistableHeaders: new Set(['x-amz-checksum-sha256']),
    });
    return { url, headers };
  }
  presignDownload(key: string, f: { filename: string; mimeType: string; inline: boolean }) {
    const ascii = f.filename.replace(/[^\x20-\x7e]|["\\%]/g, '_');
    const utf8 = encodeURIComponent(f.filename).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
    return getSignedUrl(this.s3, new GetObjectCommand({ ...this.at(key), ResponseContentType: f.mimeType,
      ResponseContentDisposition: `${f.inline ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${utf8}` }), { expiresIn: env.DOWNLOAD_URL_SECONDS });
  }

  async startMultipart(key: string, mimeType: string, size: number, sha256: string) {
    const { UploadId } = await this.s3.send(new CreateMultipartUploadCommand({ ...this.at(key), ContentType: mimeType, Metadata: { sha256 } }));
    const count = Math.ceil(size / PART_SIZE);
    const urls = await Promise.all(Array.from({ length: count }, (_, i) =>
      getSignedUrl(this.s3, new UploadPartCommand({ ...this.at(key), UploadId, PartNumber: i + 1 }), { expiresIn: env.UPLOAD_URL_SECONDS })));
    return { uploadId: UploadId!, urls };
  }
  async completeMultipart(key: string, UploadId: string, parts: { partNumber: number; etag: string }[]) {
    await this.s3.send(new CompleteMultipartUploadCommand({ ...this.at(key), UploadId, MultipartUpload: { Parts: [...parts].sort((a, b) => a.partNumber - b.partNumber).map((p) => ({ PartNumber: p.partNumber, ETag: p.etag })) } }));
  }
  async abortMultipart(key: string, UploadId: string) {
    try { await this.s3.send(new AbortMultipartUploadCommand({ ...this.at(key), UploadId })); } catch (e) { if (!isMissing(e)) throw e; }
  }
}
