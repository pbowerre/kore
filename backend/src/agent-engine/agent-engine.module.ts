import { Module } from '@nestjs/common';
import { AgentEngineService } from './agent-engine.service';
import { AgentEngineController } from './agent-engine.controller';
import { RiskModule } from '../risk/risk.module';
import { AgentsModule } from '../agents/agents.module';
import { MarketsModule } from '../markets/markets.module';
import { LedgerModule } from '../ledger/ledger.module';
import { QuantService } from '../trading/quant.service';
import { BookFeedService } from '../trading/book-feed.service';
import { AuthModule } from '../auth/auth.module';

import { ReasoningContextService } from './reasoning-context.service';
import { StructuredOutputService } from './structured-output.service';
import { IntentGateService } from './intent-gate.service';
import { CostControlService } from './cost-control.service';
import { CycleQueueService } from './cycle-queue.service';

@Module({
  imports: [RiskModule, AgentsModule, MarketsModule, LedgerModule, AuthModule],
  controllers: [AgentEngineController],
  providers: [
    AgentEngineService,
    QuantService,
    BookFeedService,
    ReasoningContextService,
    StructuredOutputService,
    IntentGateService,
    CostControlService,
    CycleQueueService,
  ],
  exports: [
    AgentEngineService,
    QuantService,
    BookFeedService,
    ReasoningContextService,
    StructuredOutputService,
    IntentGateService,
    CostControlService,
    CycleQueueService,
  ],
})
export class AgentEngineModule {}
