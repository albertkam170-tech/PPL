import { Global, Injectable, Module } from '@nestjs/common';
import { DEFAULT_SETTINGS, settingsSchema, type Settings } from '@ppl/shared';
import { PrismaService } from './prisma.service';
import { AuditService } from './audit.service';
import type { Actor } from './http';

@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}
  async get(): Promise<Settings> {
    const rows = await this.prisma.systemSetting.findMany();
    return settingsSchema.parse({ ...DEFAULT_SETTINGS, ...Object.fromEntries(rows.map((r) => [r.key, r.value])) });
  }
  async save(v: Settings, actor: Actor) {
    const before = await this.get();
    await this.prisma.$transaction(async (tx) => {
      for (const [key, value] of Object.entries(v)) await tx.systemSetting.upsert({ where: { key }, create: { key, value, updatedBy: actor.user.id }, update: { value, updatedBy: actor.user.id } });
      await this.audit.log(actor, 'SETTINGS_UPDATE', 'system_settings', null, { before, after: v }, tx);
    });
    return v;
  }
}
@Global()
@Module({ providers: [SettingsService], exports: [SettingsService] })
export class SettingsModule {}
