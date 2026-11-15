import { Injectable, OnModuleInit, Optional, Inject } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit {
  public queryCount = 0;
  private countingEnabled = false;

  enableQueryCounting(force: boolean = false) {
    if (!this.countingEnabled && (force || process.env.PRISMA_QUERY_COUNT === 'true')) {
      this.countingEnabled = true;
      this.$use(async (params, next) => {
        this.queryCount++;
        return next(params);
      });
    }
  }

  isQueryCountingEnabled(): boolean {
    return this.countingEnabled;
  }

  constructor(
    @Optional()
    @Inject('DATABASE_URL')
    databaseUrl?: string,
  ) {
    super(databaseUrl ? { datasources: { db: { url: databaseUrl } } } : undefined);
    if (process.env.PRISMA_QUERY_COUNT === 'true') {
      this.enableQueryCounting();
    }
  }

  async onModuleInit() {
    await this.$connect();
  }
}
