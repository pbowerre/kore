import { Controller, Post, Get, Param, Query, Body, Req, UseGuards, NotFoundException } from '@nestjs/common';
import { AgentEngineService } from './agent-engine.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { OwnershipGuard } from '../auth/guards/ownership.guard';

@Controller()
export class AgentEngineController {
  constructor(private readonly agentEngineService: AgentEngineService) {}

  @UseGuards(JwtAuthGuard, OwnershipGuard)
  @Post('agents/:id/simulate')
  async simulate(@Param('id') id: string, @Query('userId') userId?: string) {
    await this.agentEngineService.runAgentCycle(id, userId);
    return { success: true, message: 'Agent simulation cycle completed successfully.' };
  }

  @UseGuards(JwtAuthGuard, OwnershipGuard)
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

  @UseGuards(JwtAuthGuard)
  @Get('portfolio/positions')
  async getPositions(@Req() req: any, @Query('userId') queryUserId?: string) {
    if (queryUserId && queryUserId !== req.user.sub) {
      throw new NotFoundException(`User portfolio not found.`);
    }
    return this.agentEngineService.getPositions(req.user.sub);
  }

  @UseGuards(JwtAuthGuard)
  @Get('portfolio/trades')
  async getTrades(@Req() req: any, @Query('userId') queryUserId?: string) {
    if (queryUserId && queryUserId !== req.user.sub) {
      throw new NotFoundException(`User portfolio not found.`);
    }
    return this.agentEngineService.getTrades(req.user.sub);
  }
}
