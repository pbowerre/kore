import { Controller, Get, Post, Body, Patch, Param, Delete, Query } from '@nestjs/common';
import { AgentsService } from './agents.service';
import { CreateAgentDto } from './dto/create-agent.dto';

@Controller('agents')
export class AgentsController {
  constructor(private readonly agentsService: AgentsService) {}

  @Post()
  create(@Body() body: any) {
    const userId = body.ownerId || body.userId;
    return this.agentsService.create(body, userId);
  }

  @Get()
  findAll(@Query('role') role?: string) {
    return this.agentsService.findAll(role);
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

  @Post(':id/resume')
  resume(@Param('id') id: string) {
    return this.agentsService.updateStatus(id, 'ACTIVE');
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
