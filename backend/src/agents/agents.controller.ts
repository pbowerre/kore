import { Controller, Get, Post, Body, Param, Query, Req, UseGuards } from '@nestjs/common';
import { AgentsService } from './agents.service';
import { CreateAgentDto, CreateAgentSchema } from './dto/create-agent.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { OwnershipGuard } from '../auth/guards/ownership.guard';
import { ParseObjectIdPipe } from '../common/pipes/parse-object-id.pipe';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';

@Controller('agents')
export class AgentsController {
  constructor(private readonly agentsService: AgentsService) {}

  @UseGuards(JwtAuthGuard)
  @Post()
  create(
    @Req() req: any,
    @Body(new ZodValidationPipe(CreateAgentSchema)) body: CreateAgentDto,
  ) {
    // Invariant 9: Caller identity comes strictly from req.user.sub, ignoring any body value
    const userId = req.user.sub;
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
  findOne(@Param('id', ParseObjectIdPipe) id: string) {
    return this.agentsService.findOne(id);
  }

  @UseGuards(JwtAuthGuard, OwnershipGuard)
  @Get(':id/reasoning')
  getReasoningFeed(@Param('id', ParseObjectIdPipe) id: string) {
    return this.agentsService.getReasoningFeed(id);
  }

  @UseGuards(JwtAuthGuard, OwnershipGuard)
  @Post(':id/resume')
  resume(@Param('id', ParseObjectIdPipe) id: string) {
    return this.agentsService.updateStatus(id, 'ACTIVE');
  }

  @UseGuards(JwtAuthGuard, OwnershipGuard)
  @Post(':id/pause')
  pause(@Param('id', ParseObjectIdPipe) id: string) {
    return this.agentsService.updateStatus(id, 'PAUSED');
  }

  @UseGuards(JwtAuthGuard, OwnershipGuard)
  @Post(':id/stop')
  stop(@Param('id', ParseObjectIdPipe) id: string) {
    return this.agentsService.updateStatus(id, 'STOPPED');
  }
}
