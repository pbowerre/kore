import { Module } from '@nestjs/common';
import { AgentEngineService } from './agent-engine.service';
import { AgentEngineController } from './agent-engine.controller';
import { RiskModule } from '../risk/risk.module';
import { AgentsModule } from '../agents/agents.module';
import { MarketsModule } from '../markets/markets.module';
import { LedgerModule } from '../ledger/ledger.module';
import { QuantService } from '../trading/quant.service';

@Module({
  imports: [RiskModule, AgentsModule, MarketsModule, LedgerModule],
  controllers: [AgentEngineController],
  providers: [AgentEngineService, QuantService],
  exports: [AgentEngineService, QuantService],
})
export class AgentEngineModule {}
