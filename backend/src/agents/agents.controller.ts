import { Controller, Get, Post, Body, Patch, Param, Delete, Query, UseGuards } from '@nestjs/common';
import { AgentsService } from './agents.service';
import { CreateAgentDto } from './dto/create-agent.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { OwnershipGuard } from '../auth/guards/ownership.guard';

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

  @UseGuards(JwtAuthGuard, OwnershipGuard)
  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.agentsService.findOne(id);
  }

  @UseGuards(JwtAuthGuard, OwnershipGuard)
  @Get(':id/reasoning')
  getReasoningFeed(@Param('id') id: string) {
    return this.agentsService.getReasoningFeed(id);
  }

  @UseGuards(JwtAuthGuard, OwnershipGuard)
  @Post(':id/resume')
  resume(@Param('id') id: string) {
    return this.agentsService.updateStatus(id, 'ACTIVE');
  }

  @UseGuards(JwtAuthGuard, OwnershipGuard)
  @Post(':id/pause')
  pause(@Param('id') id: string) {
    return this.agentsService.updateStatus(id, 'PAUSED');
  }

  @UseGuards(JwtAuthGuard, OwnershipGuard)
  @Post(':id/stop')
  stop(@Param('id') id: string) {
    return this.agentsService.updateStatus(id, 'STOPPED');
  }
}
