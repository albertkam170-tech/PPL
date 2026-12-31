import { Controller, Delete, Get, Global, HttpCode, Injectable, Logger, Module, Param, ParseIntPipe, Patch, Post, Put, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import { cancelSchema, decisionSchema, pageSchema, pplCreateSchema, pplFilterSchema, pplQuerySchema, pplUpdateSchema, realisationSchema, uploadConfirmSchema, uploadRequestSchema } from '@ppl/shared';
import { Actor, Can, CurrentActor, DocBody, fail, Id, ZBody, ZQuery } from '../common/http';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../common/prisma.service';
import { FilesRepository } from '../files/files.repository';
import { FilesService } from '../files/files.service';
import { S3Service } from '../files/s3.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PplRepository } from './ppl.repository';
import { PplService } from './ppl.service';
import { WorkflowEngine } from './workflow.engine';
import { pplExcel, pplPdf } from './documents';

const EXPORT_LIMIT = 10_000;
@Injectable()
export class DocumentsService {
  private readonly log = new Logger(DocumentsService.name);
  constructor(private readonly prisma: PrismaService, private readonly repo: PplRepository, private readonly files: FilesService, private readonly audit: AuditService) {}
  async pdf(id: string, a: Actor) {
    await this.repo.findVisible(id, a.user);
    const p = await this.repo.full(id);
    await this.audit.log(a, 'PPL_PDF', 'ppl_headers', id);
    return { name: `${p.pplNumber}.pdf`, body: await pplPdf(p) };
  }
  async excel(q: z.output<typeof pplFilterSchema>, a: Actor) {
    const where = this.repo.filter(a.user, q);
    const total = await this.repo.count(where);
    if (total > EXPORT_LIMIT) throw fail.bad('TOO_MANY', `The export has ${total} rows; the limit is ${EXPORT_LIMIT}. Narrow the filter.`);
    await this.audit.log(a, 'PPL_EXPORT', 'ppl_headers', null, { filter: q, rows: total });
    return pplExcel(await this.repo.list(where, {}));
  }
  /** Files the signed-off PDF of each approved PPL in S3. A failure is retried by the next run. */
  async storeApprovalDocuments() {
    const due = await this.prisma.pplHeader.findMany({ where: { status: 'APPROVED', deletedAt: null, attachments: { none: { category: 'approval-document' } } }, select: { id: true, pplNumber: true }, take: 20 });
    for (const { id, pplNumber } of due) {
      try {
        const body = await pplPdf(await this.repo.full(id));
        await this.prisma.$transaction(async (tx) => {
          const p = await this.repo.lock(id, tx);
          if (await tx.pplAttachment.findFirst({ where: { pplId: id, category: 'approval-document' } })) return;
          const type = await tx.pplType.findUniqueOrThrow({ where: { id: p.pplTypeId } });
          await this.files.storeGenerated(p, type.code, body, `${pplNumber}-approved.pdf`, tx);
        }, { timeout: 30_000 });
      } catch (e) { this.log.error(`Approval document of ${pplNumber}: ${(e as Error).message}`); }
    }
  }
}

const inlineQuery = z.object({ inline: z.enum(['true', 'false']).default('false') });
const reassign = z.object({ userId: z.uuid() });

@ApiTags('PPL') @ApiBearerAuth() @Controller('ppl')
export class PplController {
  constructor(private readonly ppl: PplService, private readonly docs: DocumentsService) {}
  @Get() list(@ZQuery(pplQuerySchema) q: z.output<typeof pplQuerySchema>, @CurrentActor() a: Actor) { return this.ppl.list(q, a.user); }
  /** PPLs that wait for a decision by the signed-in user. */
  @Get('inbox') @Can('ppl.approve') inbox(@ZQuery(pageSchema) q: z.output<typeof pageSchema>, @CurrentActor() a: Actor) { return this.ppl.inbox(a.user, q); }
  @Get('my-cities') @Can('ppl.create') cities(@CurrentActor() a: Actor) { return this.ppl.myCities(a.user); }
  @Get('export') @Can('ppl.export')
  async export(@ZQuery(pplFilterSchema) q: z.output<typeof pplFilterSchema>, @CurrentActor() a: Actor, @Res() res: Response) {
    const b = await this.docs.excel(q, a);
    res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').attachment(`PPL-${new Date().toISOString().slice(0, 10)}.xlsx`).send(b);
  }
  @Post() @Can('ppl.create') @DocBody(pplCreateSchema) create(@ZBody(pplCreateSchema) b: z.output<typeof pplCreateSchema>, @CurrentActor() a: Actor) { return this.ppl.create(b, a); }
  @Get(':id') get(@Id() id: string, @CurrentActor() a: Actor) { return this.ppl.get(id, a.user); }
  @Put(':id') @Can('ppl.create') @DocBody(pplUpdateSchema) update(@Id() id: string, @ZBody(pplUpdateSchema) b: z.output<typeof pplUpdateSchema>, @CurrentActor() a: Actor) { return this.ppl.update(id, b, a); }
  /** Only for a draft that was never submitted. */
  @Delete(':id') @Can('ppl.create') @HttpCode(204) remove(@Id() id: string, @CurrentActor() a: Actor) { return this.ppl.remove(id, a); }
  @Post(':id/submit') @Can('ppl.create') @HttpCode(204) submit(@Id() id: string, @CurrentActor() a: Actor) { return this.ppl.submit(id, a); }
  @Post(':id/decision') @Can('ppl.approve') @HttpCode(204) @DocBody(decisionSchema) decide(@Id() id: string, @ZBody(decisionSchema) b: z.output<typeof decisionSchema>, @CurrentActor() a: Actor) { return this.ppl.decide(id, b.decision, b.comment, a); }
  @Post(':id/cancel') @Can('ppl.create') @HttpCode(204) @DocBody(cancelSchema) cancel(@Id() id: string, @ZBody(cancelSchema) b: z.output<typeof cancelSchema>, @CurrentActor() a: Actor) { return this.ppl.cancel(id, b.reason, a); }
  @Put(':id/realisation') @Can('ppl.realisation') @HttpCode(204) @DocBody(realisationSchema) realise(@Id() id: string, @ZBody(realisationSchema) b: z.output<typeof realisationSchema>, @CurrentActor() a: Actor) { return this.ppl.realise(id, b, a); }
  /** The request exactly as it was submitted in that revision. */
  @Get(':id/revisions/:no') revision(@Id() id: string, @Param('no', ParseIntPipe) no: number, @CurrentActor() a: Actor) { return this.ppl.revision(id, no, a.user); }
  @Get(':id/pdf') async pdf(@Id() id: string, @CurrentActor() a: Actor, @Res() res: Response) { const f = await this.docs.pdf(id, a); res.type('application/pdf').attachment(f.name).send(f.body); }
  /** Moves an open approval step to another approver, e.g. during leave. */
  @Patch('steps/:stepId/approver') @Can('workflow.manage') @HttpCode(204) @DocBody(reassign) reassign(@Id('stepId') id: string, @ZBody(reassign) b: { userId: string }, @CurrentActor() a: Actor) { return this.ppl.reassign(id, b.userId, a); }
}

@ApiTags('Files') @ApiBearerAuth() @Controller('files')
export class FilesController {
  constructor(private readonly files: FilesService) {}
  /** Step 1. Returns a pre-signed URL, or one URL per part for a large file. */
  @Post('uploads') @DocBody(uploadRequestSchema) request(@ZBody(uploadRequestSchema) b: z.output<typeof uploadRequestSchema>, @CurrentActor() a: Actor) { return this.files.requestUpload(b, a); }
  /** Step 2, after the browser sent the bytes to S3. Verifies the object and links it to the PPL. */
  @Post('uploads/:id/confirm') @DocBody(uploadConfirmSchema) confirm(@Id() id: string, @ZBody(uploadConfirmSchema) b: z.output<typeof uploadConfirmSchema>, @CurrentActor() a: Actor) { return this.files.confirmUpload(id, b.parts, a); }
  /** A short-lived pre-signed URL. Every call is written to the audit log. */
  @Get('attachments/:id/url') url(@Id() id: string, @ZQuery(inlineQuery) q: { inline: string }, @CurrentActor() a: Actor) { return this.files.downloadUrl(id, q.inline === 'true', a); }
  @Delete('attachments/:id') @HttpCode(204) remove(@Id() id: string, @CurrentActor() a: Actor) { return this.files.remove(id, a); }
}

@ApiTags('Notifications') @ApiBearerAuth() @Controller('notifications')
export class NotificationsController {
  constructor(private readonly n: NotificationsService) {}
  @Get() list(@ZQuery(pageSchema) q: z.output<typeof pageSchema>, @CurrentActor() a: Actor) { return this.n.list(a.user.id, q); }
  @Post('read-all') @HttpCode(204) all(@CurrentActor() a: Actor) { return this.n.markRead(a.user.id); }
  @Post(':id/read') @HttpCode(204) read(@Id() id: string, @CurrentActor() a: Actor) { return this.n.markRead(a.user.id, id); }
}

@Global()
@Module({
  controllers: [PplController, FilesController, NotificationsController],
  providers: [PplRepository, PplService, WorkflowEngine, DocumentsService, S3Service, FilesRepository, FilesService, NotificationsService],
  exports: [PplRepository, DocumentsService, S3Service, FilesService, NotificationsService],
})
export class PplModule {}
