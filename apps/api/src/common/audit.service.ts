import { Global, Injectable, Module } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService, Repository, Tx } from './prisma.service';
import type { Actor } from './http';

@Injectable()
export class AuditService extends Repository {
  constructor(p: PrismaService) { super(p); }
  /** Pass the transaction so that the action and its record succeed or fail together. */
  async log(actor: Actor | null, action: string, entity: string, entityId: string | null, detail?: unknown, tx?: Tx) {
    await this.db(tx).auditLog.create({ data: {
      userId: actor?.user.id ?? null, action, entity, entityId, ip: actor?.ip, userAgent: actor?.userAgent,
      detail: detail === undefined ? undefined : (JSON.parse(JSON.stringify(detail)) as Prisma.InputJsonValue),
    } });
  }
}
@Global()
@Module({ providers: [AuditService], exports: [AuditService] })
export class AuditModule {}
