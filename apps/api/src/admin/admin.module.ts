import { Controller, Get, Module, Put, ServiceUnavailableException } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { auditQuerySchema, settingsSchema, type Settings } from '@ppl/shared';
import { Actor, Can, CurrentActor, DocBody, page, Public, ZBody, ZQuery } from '../common/http';
import { PrismaService } from '../common/prisma.service';
import { SettingsService } from '../common/settings.service';
import { S3Service } from '../files/s3.service';
import { dayRange } from '../ppl/ppl.repository';

@ApiTags('Administration') @ApiBearerAuth() @Controller()
export class AdminController {
  constructor(private readonly settings: SettingsService, private readonly prisma: PrismaService) {}
  /** Every signed-in user may read these: the forms need the VAT rate and the file size limit. */
  @Get('settings') get() { return this.settings.get(); }
  @Put('settings') @Can('setting.manage') @DocBody(settingsSchema) save(@ZBody(settingsSchema) b: Settings, @CurrentActor() a: Actor) { return this.settings.save(b, a); }
  @Get('audit-logs') @Can('audit.view') async audit(@ZQuery(auditQuerySchema) q: z.output<typeof auditQuerySchema>) {
    const where = { entity: q.entity, entityId: q.entityId, action: q.action, createdAt: dayRange(q.from, q.to), ...(q.search ? { user: { fullName: { contains: q.search, mode: 'insensitive' as const } } } : {}) };
    const [items, total] = await Promise.all([this.prisma.auditLog.findMany({ where, include: { user: { select: { fullName: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }), this.prisma.auditLog.count({ where })]);
    return page(items, total, q);
  }
}
@ApiTags('Health') @Public() @Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService, private readonly s3: S3Service) {}
  @Get() live() { return { status: 'ok' }; }
  /** Checks PostgreSQL and S3. */
  @Get('ready') async ready() {
    const [db, storage] = await Promise.allSettled([this.prisma.$queryRaw`SELECT 1`, this.s3.headBucket()]);
    const r = { database: db.status === 'fulfilled' ? 'ok' : 'down', storage: storage.status === 'fulfilled' ? 'ok' : 'down' };
    if (r.database !== 'ok' || r.storage !== 'ok') throw new ServiceUnavailableException({ code: 'NOT_READY', message: 'A dependency is not available', ...r });
    return { status: 'ok', ...r };
  }
}
@Module({ controllers: [AdminController, HealthController] })
export class AdminModule {}
