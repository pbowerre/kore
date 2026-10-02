import { Controller, Get, Post, Body, Patch, Param, Delete, UseGuards } from '@nestjs/common';
import { AgentsService } from './agents.service';
import { CreateAgentDto } from './dto/create-agent.dto';

@Controller('agents')
export class AgentsController {
  constructor(private readonly agentsService: AgentsService) {}

  @Post()
  create(@Body() createAgentDto: CreateAgentDto) {
    // Hardcoding a mock userId for now until Auth is implemented
    const mockUserId = '60d5ecb8b392d7001f3e3a45';
    return this.agentsService.create(createAgentDto, mockUserId);
  }

  @Get()
  findAll() {
    return this.agentsService.findAll();
  }

  @Get('feed/global')
  getGlobalReasoningFeed() {
    return this.agentsService.getGlobalReasoningFeed();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.agentsService.findOne(id);
  }

  @Get(':id/reasoning')
  getReasoningFeed(@Param('id') id: string) {
    return this.agentsService.getReasoningFeed(id);
  }

  @Post(':id/pause')
  pause(@Param('id') id: string) {
    return this.agentsService.updateStatus(id, 'PAUSED');
  }

  @Post(':id/stop')
  stop(@Param('id') id: string) {
    return this.agentsService.updateStatus(id, 'STOPPED');
  }
}
