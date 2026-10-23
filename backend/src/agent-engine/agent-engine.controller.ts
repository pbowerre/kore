import { Controller, Post, Get, Param, Query, Body } from '@nestjs/common';
import { AgentEngineService } from './agent-engine.service';

@Controller()
export class AgentEngineController {
  constructor(private readonly agentEngineService: AgentEngineService) {}

  @Post('agents/:id/simulate')
  async simulate(@Param('id') id: string, @Query('userId') userId?: string) {
    await this.agentEngineService.runAgentCycle(id, userId);
    return { success: true, message: 'Agent simulation cycle completed successfully.' };
  }

  @Post('agents/:id/deploy')
  async deploy(
    @Param('id') id: string,
    @Body() body: { userId?: string; allocatedCapital: number; maxPositionSize?: number; executionMode?: 'PAPER' | 'LIVE' },
  ) {
    return this.agentEngineService.deployAgent(id, body);
  }

  @Post('agents/run-cycle')
  async runAllCycles() {
    await this.agentEngineService.runAllActiveCycles();
    return { success: true, message: 'Multi-agent scan and execution cycle completed.' };
  }

  @Get('system/summary')
  async getSystemSummary() {
    return this.agentEngineService.getPlatformSummary();
  }

  @Get('portfolio/positions')
  async getPositions(@Query('userId') userId?: string) {
    return this.agentEngineService.getPositions(userId);
  }

  @Get('portfolio/trades')
  async getTrades(@Query('userId') userId?: string) {
    return this.agentEngineService.getTrades(userId);
  }
}
