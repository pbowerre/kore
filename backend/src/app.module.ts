import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PrismaModule } from './prisma/prisma.module';
import { AgentsModule } from './agents/agents.module';
import { MarketsModule } from './markets/markets.module';
import { RiskModule } from './risk/risk.module';
import { AgentEngineModule } from './agent-engine/agent-engine.module';
import { WaitlistModule } from './waitlist/waitlist.module';
import { AuthModule } from './auth/auth.module';
import { LedgerModule } from './ledger/ledger.module';

@Module({
  imports: [
    PrismaModule, 
    AgentsModule, 
    MarketsModule, 
    RiskModule, 
    AgentEngineModule,
    WaitlistModule,
    AuthModule,
    LedgerModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}

