import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService, Repository, Tx } from '../common/prisma.service';

@Injectable()
export class FilesRepository extends Repository {
  constructor(p: PrismaService) { super(p); }
  createFile(data: Prisma.FileObjectUncheckedCreateInput) { return this.prisma.fileObject.create({ data }); }
  file(id: string) { return this.prisma.fileObject.findUnique({ where: { id }, include: { ppl: true } }); }
  updateFile(id: string, data: Prisma.FileObjectUncheckedUpdateInput, tx?: Tx) { return this.db(tx).fileObject.update({ where: { id }, data }); }
  /** Atomic step from PENDING, so a file cannot be registered twice or registered after its clean-up. */
  async settle(id: string, data: Prisma.FileObjectUncheckedUpdateManyInput, tx?: Tx) { return (await this.db(tx).fileObject.updateMany({ where: { id, status: 'PENDING' }, data })).count === 1; }
  attachment(id: string, tx?: Tx) { return this.db(tx).pplAttachment.findFirst({ where: { id, deletedAt: null }, include: { file: true, ppl: true } }); }
  createAttachment(data: Prisma.PplAttachmentUncheckedCreateInput, tx?: Tx) { return this.db(tx).pplAttachment.create({ data, include: { file: true } }); }
  updateAttachment(id: string, data: Prisma.PplAttachmentUncheckedUpdateInput, tx?: Tx) { return this.db(tx).pplAttachment.update({ where: { id }, data }); }
  previousVersion(groupId: string, below: number, tx?: Tx) { return this.db(tx).pplAttachment.findFirst({ where: { groupId, version: { lt: below }, deletedAt: null }, orderBy: { version: 'desc' } }); }
  expired(before: Date) { return this.prisma.fileObject.findMany({ where: { status: 'PENDING', expiresAt: { lt: before } }, take: 200 }); }
  awaitingScan() { return this.prisma.fileObject.findMany({ where: { status: 'VERIFIED', scanStatus: 'PENDING' }, include: { attachment: true, ppl: true }, take: 200, orderBy: { createdAt: 'asc' } }); }
}
