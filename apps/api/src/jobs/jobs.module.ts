import { Injectable, Logger, Module } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { env } from '../common/env';
import { PrismaService } from '../common/prisma.service';
import { FilesService } from '../files/files.service';
import { NotificationsService } from '../notifications/notifications.service';
import { DocumentsService } from '../ppl/ppl.module';

@Injectable()
export class JobsService {
  private readonly log = new Logger('Jobs');
  constructor(private readonly prisma: PrismaService, private readonly files: FilesService, private readonly mail: NotificationsService, private readonly docs: DocumentsService) {}
  /** A database lock keeps a job from running on two instances at once. */
  private async once(id: number, name: string, work: () => Promise<unknown>) {
    if (!env.JOBS_ENABLED) return;
    try {
      await this.prisma.$transaction(async (tx) => {
        const [r] = await tx.$queryRaw<{ ok: boolean }[]>`SELECT pg_try_advisory_xact_lock(7341, ${id}::int) AS ok`;
        if (r?.ok) await work();
      }, { timeout: 10 * 60_000, maxWait: 10_000 });
    } catch (e) { this.log.error(`${name}: ${(e as Error).message}`); }
  }
  @Cron('*/20 * * * * *') email() { return this.once(1, 'email', () => this.mail.sendPending()); }
  @Cron('10,40 * * * * *') scans() { return this.once(2, 'scans', () => this.files.pollScans()); }
  @Cron('5,35 * * * * *') documents() { return this.once(3, 'documents', () => this.docs.storeApprovalDocuments()); }
  @Cron('0 */10 * * * *') orphans() { return this.once(4, 'orphans', () => this.files.cleanOrphans()); }
  @Cron('0 5 * * * *') reminders() { return this.once(5, 'reminders', () => this.mail.remindApprovers()); }
  @Cron('0 30 2 * * *') tokens() { return this.once(6, 'tokens', () => this.prisma.refreshToken.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 30 * 86_400_000) } } })); }
}
@Module({ providers: [JobsService], exports: [JobsService] })
export class JobsModule {}
