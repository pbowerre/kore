import { Controller, Post, Param } from '@nestjs/common';
import { AgentEngineService } from './agent-engine.service';

@Controller('agents')
export class AgentEngineController {
  constructor(private readonly agentEngineService: AgentEngineService) {}

  @Post(':id/simulate')
  async simulate(@Param('id') id: string) {
    await this.agentEngineService.runAgentCycle(id);
    return { message: 'Agent simulation cycle completed successfully.' };
  }
}
