import { Global, Injectable, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { env } from './env';

export type Tx = Prisma.TransactionClient;

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() { super({ datasourceUrl: env.DATABASE_URL }); }
  onModuleInit() { return this.$connect(); }
  onModuleDestroy() { return this.$disconnect(); }
}
/** Base for repositories: every method can join a caller's transaction. */
export abstract class Repository {
  constructor(protected readonly prisma: PrismaService) {}
  protected db(tx?: Tx): Tx { return tx ?? this.prisma; }
}
@Global()
@Module({ providers: [PrismaService], exports: [PrismaService] })
export class PrismaModule {}
