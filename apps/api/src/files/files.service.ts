import { Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { FileObject, PplHeader } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { CLAIM_CATEGORIES, EDITABLE_STATUSES, extensionOf, type AttachmentCategory, type UploadRequest } from '@ppl/shared';
import { env } from '../common/env';
import { fail, ValidationFailed, type Actor } from '../common/http';
import { PrismaService, Tx } from '../common/prisma.service';
import { AuditService } from '../common/audit.service';
import { SettingsService } from '../common/settings.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PplRepository } from '../ppl/ppl.repository';
import { FilesRepository } from './files.repository';
import { isMissing, PART_SIZE, S3Service } from './s3.service';
import { createScanner, type MalwareScanner } from './scanner';
import { SignatureCheck } from './signature';

const INLINE = /^(application\/pdf|image\/)/;
const CONFIRM_GRACE_MS = 30 * 60_000;
const jakartaYear = (d: Date) => new Intl.DateTimeFormat('en', { timeZone: 'Asia/Jakarta', year: 'numeric' }).format(d);
export const objectKey = (p: { createdAt: Date; pplNumber: string }, typeCode: string, category: string, ext: string) =>
  `ppl/${jakartaYear(p.createdAt)}/${typeCode}/${p.pplNumber}/${category}/${randomUUID()}.${ext}`;

@Injectable()
export class FilesService {
  private readonly log = new Logger(FilesService.name);
  private readonly scanner: MalwareScanner;
  constructor(
    private readonly prisma: PrismaService, private readonly repo: FilesRepository, private readonly ppls: PplRepository, private readonly s3: S3Service,
    private readonly audit: AuditService, private readonly settings: SettingsService, private readonly notifications: NotificationsService,
  ) { this.scanner = createScanner(s3); }

  private assertMayWrite(ppl: Pick<PplHeader, 'status' | 'requesterId'>, category: string, actor: Actor) {
    if (category === 'approval-document') throw fail.forbidden('Approval documents are created by the system');
    const mine = ppl.requesterId === actor.user.id;
    if (EDITABLE_STATUSES.includes(ppl.status) && mine) return;
    if (ppl.status === 'APPROVED' && CLAIM_CATEGORIES.includes(category as AttachmentCategory) && (mine || actor.user.permissions.has('ppl.realisation'))) return;
    throw fail.forbidden(ppl.status === 'APPROVED' ? 'After approval only claim documents can be added' : 'Attachments cannot be changed at this stage');
  }

  /** Step 1: check permission and metadata, then hand out a pre-signed URL. */
  async requestUpload(b: UploadRequest, actor: Actor) {
    const ppl = await this.ppls.findVisible(b.pplId, actor.user);
    this.assertMayWrite(ppl, b.category, actor);
    const { maxFileSizeMb } = await this.settings.get();
    if (b.size > maxFileSizeMb * 1024 * 1024) throw new ValidationFailed([{ path: 'size', message: `The file is larger than ${maxFileSizeMb} MB` }]);
    if (b.replacesAttachmentId) this.assertReplaceable(await this.repo.attachment(b.replacesAttachmentId), b.pplId, b.category);
    const key = objectKey(ppl, ppl.pplType.code, b.category, extensionOf(b.filename));
    const multipart = b.size > env.MULTIPART_THRESHOLD_MB * 1024 * 1024 ? await this.s3.startMultipart(key, b.mimeType, b.size, b.sha256) : null;
    const file = await this.repo.createFile({
      pplId: b.pplId, bucket: this.s3.bucket, objectKey: key, originalFilename: b.filename, mimeType: b.mimeType, sizeBytes: b.size, sha256: b.sha256,
      category: b.category, replacesId: b.replacesAttachmentId ?? null, uploadId: multipart?.uploadId, uploadedBy: actor.user.id,
      expiresAt: new Date(Date.now() + env.UPLOAD_URL_SECONDS * 1000 + CONFIRM_GRACE_MS),
    });
    if (multipart) return { fileId: file.id, mode: 'multipart' as const, partSize: PART_SIZE, partUrls: multipart.urls };
    return { fileId: file.id, mode: 'single' as const, ...(await this.s3.presignUpload(key, b)) };
  }
  private assertReplaceable(a: Awaited<ReturnType<FilesRepository['attachment']>>, pplId: string, category: string) {
    if (!a || a.pplId !== pplId || a.category !== category) throw new NotFoundException({ code: 'NOT_FOUND', message: 'The document to replace was not found' });
    if (a.lockedAt) throw fail.conflict('LOCKED', 'An approved document cannot be replaced');
    if (!a.isCurrent) throw fail.conflict('OLD_VERSION', 'A newer version of this document already exists');
  }

  /** Step 2: verify what S3 really received, then register it. */
  async confirmUpload(fileId: string, parts: { partNumber: number; etag: string }[] | undefined, actor: Actor) {
    const file = await this.repo.file(fileId);
    if (!file || file.uploadedBy !== actor.user.id) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Upload not found' });
    if (file.status !== 'PENDING' || file.expiresAt < new Date()) throw fail.conflict('UPLOAD_CLOSED', 'This upload is finished or has expired. Please upload the file again.');
    if (file.uploadId) {
      const want = Math.ceil(Number(file.sizeBytes) / PART_SIZE);
      if (new Set(parts?.map((p) => p.partNumber)).size !== want || parts!.length !== want) throw fail.bad('PARTS', `Expected ${want} uploaded parts`);
      try { await this.s3.completeMultipart(file.objectKey, file.uploadId, parts!); } catch (e) { throw this.storageError(e, 'The parts could not be joined. Please upload the file again.'); }
      await this.repo.updateFile(file.id, { uploadId: null });
    }
    let v: Awaited<ReturnType<FilesService['verify']>>;
    try { v = await this.verify(file); } catch (e) { throw this.storageError(e, 'The file has not reached storage. Please upload it again.'); }
    if (v.problem) {
      await this.discard(file, v.scan.status, v.problem, actor);
      throw new ValidationFailed([{ path: 'file', message: v.problem }], v.problem);
    }
    // If this transaction fails the row stays PENDING, and the clean-up job removes the object.
    return this.prisma.$transaction(async (tx) => {
      const ppl = await this.ppls.lock(file.pplId, tx);
      this.assertMayWrite(ppl, file.category, actor);
      let group: string = randomUUID();
      let version = 1;
      if (file.replacesId) {
        const old = await this.repo.attachment(file.replacesId, tx);
        this.assertReplaceable(old, file.pplId, file.category);
        group = old!.groupId; version = old!.version + 1;
        await this.repo.updateAttachment(old!.id, { isCurrent: false, updatedBy: actor.user.id }, tx);
      }
      const settled = await this.repo.settle(file.id, { status: 'VERIFIED', scanStatus: v.scan.status, scanDetail: v.scan.detail, scannedAt: v.scan.status === 'PENDING' ? null : new Date(), s3VersionId: v.versionId, uploadedAt: new Date() }, tx);
      if (!settled) throw fail.conflict('UPLOAD_CLOSED', 'This upload is already finished');
      const a = await this.repo.createAttachment({ pplId: file.pplId, fileId: file.id, category: file.category, groupId: group, version, createdBy: actor.user.id }, tx);
      await this.audit.log(actor, version > 1 ? 'FILE_REPLACE' : 'FILE_UPLOAD', 'ppl_attachments', a.id, { pplId: file.pplId, category: file.category, filename: file.originalFilename, version, sha256: file.sha256 }, tx);
      return { id: a.id, category: a.category, version: a.version, scanStatus: a.file.scanStatus };
    });
  }
  private storageError(e: unknown, message: string) {
    if (isMissing(e)) return fail.conflict('NOT_UPLOADED', message);
    this.log.error(`Storage: ${(e as Error).message}`);
    return new ServiceUnavailableException({ code: 'STORAGE', message: 'File storage is not available at the moment. Please try again.' });
  }

  /** Reads the object once: size, SHA-256, file signature and malware scan. */
  private async verify(file: FileObject) {
    const head = await this.s3.headObject(file.objectKey);
    const out = (problem: string | null, scan: Awaited<ReturnType<ReturnType<MalwareScanner['open']>['finish']>> = { status: 'PENDING' }) => ({ problem, scan, versionId: head.VersionId ?? null });
    if (BigInt(head.ContentLength ?? -1) !== file.sizeBytes) return out('The uploaded size is different from the selected file');
    const body = await this.s3.getObject(file.objectKey);
    const hash = createHash('sha256');
    const sig = new SignatureCheck(extensionOf(file.objectKey));
    const sink = this.scanner.open();
    for await (const c of body as AsyncIterable<Buffer>) { hash.update(c); sig.write(c); await sink.write(c); }
    const scan = await sink.finish();
    if (hash.digest('hex') !== file.sha256) return out('The checksum does not match the selected file', scan);
    if (scan.status === 'INFECTED') return out(`Malware was found in this file (${scan.detail})`, scan);
    const problem = sig.finish();
    if (problem) return out(problem, scan);
    if (scan.status === 'ERROR') { this.log.error(`Malware scan: ${scan.detail}`); throw new Error('Malware scanner is not available'); }
    return out(null, scan);
  }
  private async discard(file: FileObject, scan: FileObject['scanStatus'], reason: string, actor: Actor) {
    // Delete first: if that fails, the row stays PENDING and the clean-up job tries again.
    await this.s3.deleteObject(file.objectKey);
    await this.repo.settle(file.id, { status: 'REJECTED', scanStatus: scan, scanDetail: reason.slice(0, 300), deletedAt: new Date() });
    await this.audit.log(actor, 'FILE_REJECTED', 'file_objects', file.id, { pplId: file.pplId, filename: file.originalFilename, reason });
  }

  async downloadUrl(id: string, inline: boolean, actor: Actor) {
    const a = await this.repo.attachment(id);
    if (!a) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Document not found' });
    await this.ppls.findVisible(a.pplId, actor.user);
    if (a.file.scanStatus !== 'CLEAN') throw fail.conflict('NOT_SCANNED', 'This file is still being checked for malware');
    const canInline = inline && INLINE.test(a.file.mimeType);
    const url = await this.s3.presignDownload(a.file.objectKey, { filename: a.file.originalFilename, mimeType: a.file.mimeType, inline: canInline });
    await this.audit.log(actor, canInline ? 'FILE_PREVIEW' : 'FILE_DOWNLOAD', 'ppl_attachments', a.id, { pplId: a.pplId, filename: a.file.originalFilename, version: a.version });
    return { url, expiresIn: env.DOWNLOAD_URL_SECONDS, inline: canInline, mimeType: a.file.mimeType, filename: a.file.originalFilename };
  }

  async remove(id: string, actor: Actor) {
    const target = await this.prisma.$transaction(async (tx) => {
      const seen = await this.repo.attachment(id, tx);
      if (!seen) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Document not found' });
      const ppl = await this.ppls.lock(seen.pplId, tx);
      const a = await this.repo.attachment(id, tx);
      if (!a || a.lockedAt) throw fail.conflict('LOCKED', 'An approved document cannot be deleted');
      this.assertMayWrite(ppl, a.category, actor);
      if (!a.isCurrent) throw fail.conflict('OLD_VERSION', 'Earlier versions are kept as history');
      await this.repo.updateAttachment(a.id, { deletedAt: new Date(), isCurrent: false, updatedBy: actor.user.id }, tx);
      const prev = await this.repo.previousVersion(a.groupId, a.version, tx);
      if (prev && !prev.lockedAt) await this.repo.updateAttachment(prev.id, { isCurrent: true, updatedBy: actor.user.id }, tx);
      // A document that approvers have already seen stays in storage as evidence.
      const wasSubmitted = !!ppl.submittedAt && a.createdAt <= ppl.submittedAt;
      if (!wasSubmitted) await this.repo.updateFile(a.fileId, { status: 'DELETED', deletedAt: new Date() }, tx);
      await this.audit.log(actor, 'FILE_DELETE', 'ppl_attachments', a.id, { pplId: a.pplId, filename: a.file.originalFilename, version: a.version, objectKept: wasSubmitted }, tx);
      return wasSubmitted ? null : a.file.objectKey;
    });
    if (target) await this.s3.deleteObject(target).catch((e) => this.log.error(`Could not delete ${target}: ${e.message}`));
  }

  /** Stores a document made by the server. It is locked from the start. */
  async storeGenerated(ppl: { id: string; pplNumber: string; createdAt: Date; requesterId: string }, typeCode: string, body: Buffer, filename: string, tx: Tx) {
    const sha256 = createHash('sha256').update(body).digest('hex');
    const key = objectKey(ppl, typeCode, 'approval-document', 'pdf');
    const now = new Date();
    const s3VersionId = await this.s3.uploadObject(key, body, 'application/pdf', sha256);
    try {
      const f = await tx.fileObject.create({ data: { pplId: ppl.id, bucket: this.s3.bucket, objectKey: key, s3VersionId, originalFilename: filename, mimeType: 'application/pdf', sizeBytes: body.length, sha256, status: 'VERIFIED', scanStatus: 'CLEAN', scanDetail: 'Generated by the system', scannedAt: now, category: 'approval-document', uploadedBy: ppl.requesterId, uploadedAt: now, expiresAt: now } });
      return await tx.pplAttachment.create({ data: { pplId: ppl.id, fileId: f.id, category: 'approval-document', groupId: randomUUID(), lockedAt: now } });
    } catch (e) { await this.s3.deleteObject(key).catch(() => undefined); throw e; }
  }

  // ----- Jobs -----
  /** Removes uploads that were never confirmed, or whose registration failed. */
  async cleanOrphans(now = new Date()) {
    let n = 0;
    for (const f of await this.repo.expired(new Date(now.getTime() - 10 * 60_000))) {
      try {
        if (f.uploadId) await this.s3.abortMultipart(f.objectKey, f.uploadId);
        await this.s3.deleteObject(f.objectKey);
        if (await this.repo.settle(f.id, { status: 'EXPIRED', deletedAt: new Date() })) { n++; await this.audit.log(null, 'FILE_ORPHAN_REMOVED', 'file_objects', f.id, { objectKey: f.objectKey }); }
      } catch (e) { this.log.error(`Orphan ${f.objectKey}: ${(e as Error).message}`); }
    }
    return n;
  }
  /** Collects verdicts from a scanner that works in the background (GuardDuty). */
  async pollScans() {
    if (!this.scanner.poll) return;
    for (const f of await this.repo.awaitingScan()) {
      try {
        const r = await this.scanner.poll(f.objectKey);
        if (r.status === 'PENDING') continue;
        if (r.status !== 'INFECTED') { await this.repo.updateFile(f.id, { scanStatus: r.status, scanDetail: r.detail, scannedAt: new Date() }); continue; }
        await this.s3.deleteObject(f.objectKey);
        await this.prisma.$transaction(async (tx) => {
          await this.repo.updateFile(f.id, { status: 'REJECTED', scanStatus: 'INFECTED', scanDetail: r.detail, scannedAt: new Date(), deletedAt: new Date() }, tx);
          if (f.attachment) await this.repo.updateAttachment(f.attachment.id, { deletedAt: new Date(), isCurrent: false }, tx);
          await this.notifications.notify([f.uploadedBy], { type: 'MALWARE', pplId: f.pplId, title: `File removed from ${f.ppl.pplNumber}`, body: `Malware was found in "${f.originalFilename}". The file was removed.` }, tx);
          await this.audit.log(null, 'FILE_REJECTED', 'file_objects', f.id, { pplId: f.pplId, reason: r.detail }, tx);
        });
      } catch (e) { this.log.error(`Scan result of ${f.objectKey}: ${(e as Error).message}`); }
    }
  }
}
