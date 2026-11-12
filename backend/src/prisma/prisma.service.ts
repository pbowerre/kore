import { Injectable, OnModuleInit, Optional, Inject } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit {
  public queryCount = 0;

  enableQueryCounting() {
    this.$use(async (params, next) => {
      this.queryCount++;
      return next(params);
    });
  }

  constructor(
    @Optional()
    @Inject('DATABASE_URL')
    databaseUrl?: string,
  ) {
    super(databaseUrl ? { datasources: { db: { url: databaseUrl } } } : undefined);
  }

  async onModuleInit() {
    await this.$connect();
  }
}
