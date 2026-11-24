import { Module } from '@nestjs/common';
import { LedgerService } from './ledger.service';
import { PrismaModule } from '../prisma/prisma.module';
import { MetricsService } from '../common/metrics.service';

@Module({
  imports: [PrismaModule],
  providers: [LedgerService, MetricsService],
  exports: [LedgerService, MetricsService],
})
export class LedgerModule {}

