import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { LedgerModule } from '../ledger/ledger.module';
import { WalletDerivationService } from './wallet-derivation.service';
import { PolygonChainService } from '../chain/polygon-chain.service';
import { MetricsService } from '../common/metrics.service';

@Module({
  imports: [PrismaModule, LedgerModule],
  providers: [WalletDerivationService, PolygonChainService, MetricsService],
  exports: [WalletDerivationService, PolygonChainService, MetricsService],
})
export class WalletModule {}
