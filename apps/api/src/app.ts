import { ConsoleLogger, Module, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ScheduleModule } from '@nestjs/schedule';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { ThrottlerModule } from '@nestjs/throttler';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AdminModule } from './admin/admin.module';
import { AuthModule } from './auth/auth.module';
import { AuditModule } from './common/audit.service';
import { env, isDeployed } from './common/env';
import { ErrorFilter } from './common/http';
import { PrismaModule } from './common/prisma.service';
import { SettingsModule } from './common/settings.service';
import { PplConfigModule } from './config-ppl/config.module';
import { JobsModule } from './jobs/jobs.module';
import { MasterModule } from './master/master.module';
import { PplModule } from './ppl/ppl.module';
import { ReportsModule } from './reports/reports.module';
import { UsersModule } from './users/users.module';

@Module({ imports: [
  // Generous, because a whole office can share one address. Sign-in has its own, lower limit.
  ThrottlerModule.forRoot([{ ttl: 60_000, limit: 1200 }]), ScheduleModule.forRoot(),
  PrismaModule, AuditModule, SettingsModule, AuthModule, PplModule, PplConfigModule, MasterModule, UsersModule, ReportsModule, AdminModule, JobsModule,
] })
export class AppModule {}

export async function createApp() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: env.NODE_ENV === 'test' ? ['error'] : new ConsoleLogger({ json: isDeployed }) });
  app.setGlobalPrefix('api/v1');
  app.set('trust proxy', 1); // one load balancer (or the Next.js proxy in development)
  app.use(helmet());
  app.use(cookieParser());
  app.useBodyParser('json', { limit: '2mb' });
  app.useGlobalFilters(new ErrorFilter());
  // The browser reaches the API on the same origin as the web application, so no CORS is opened.
  app.enableShutdownHooks();
  return app;
}
export function openApi(app: INestApplication) {
  return SwaggerModule.createDocument(app, new DocumentBuilder().setTitle('PPL Management System API').setVersion('1.0.0').addBearerAuth()
    .setDescription('Errors have the form { statusCode, code, message, errors? }. Lists have the form { items, total, page, pageSize }.').build());
}
