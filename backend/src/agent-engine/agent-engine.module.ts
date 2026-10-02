import { Module } from '@nestjs/common';
import { AgentEngineService } from './agent-engine.service';
import { AgentEngineController } from './agent-engine.controller';
import { RiskModule } from '../risk/risk.module';
import { AgentsModule } from '../agents/agents.module';
import { MarketsModule } from '../markets/markets.module';

@Module({
  imports: [RiskModule, AgentsModule, MarketsModule],
  controllers: [AgentEngineController],
  providers: [AgentEngineService],
  exports: [AgentEngineService],
})
export class AgentEngineModule {}
