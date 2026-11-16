import {
  Controller,
  Post,
  Get,
  Param,
  Query,
  Body,
  Req,
  Res,
  UseGuards,
  NotFoundException,
  BadRequestException,
  HttpException,
  HttpStatus,
  Optional,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AgentEngineService } from './agent-engine.service';
import { RedisService } from '../redis/redis.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { OwnershipGuard } from '../auth/guards/ownership.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { ParseObjectIdPipe } from '../common/pipes/parse-object-id.pipe';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import {
  SimulateAgentSchema,
  SimulateAgentDto,
  DeployAgentSchema,
  DeployAgentDto,
} from './dto/agent-engine.dto';

@Controller()
export class AgentEngineController {
  constructor(
    private readonly agentEngineService: AgentEngineService,
    @Optional() private readonly redisService?: RedisService,
  ) {}

  @UseGuards(JwtAuthGuard, OwnershipGuard)
  @Post('agents/:id/simulate')
  async simulate(
    @Param('id', ParseObjectIdPipe) id: string,
    @Req() req: any,
    @Res({ passthrough: true }) res: any,
    @Body(new ZodValidationPipe(SimulateAgentSchema)) body?: SimulateAgentDto,
    @Query('userId') queryUserId?: string,
  ) {
    // Invariant 9: Caller identity comes from req.user.sub.
    // Reject with 400 if client attempts to pass a mismatched userId
    if (body?.userId && body.userId !== req.user.sub) {
      throw new BadRequestException('userId in request body does not match authenticated user.');
    }
    if (queryUserId && queryUserId !== req.user.sub) {
      throw new BadRequestException('userId in query parameters does not match authenticated user.');
    }

    const idempotencyKey =
      (req.headers?.['idempotency-key'] as string) || (body as any)?.idempotencyKey;
    if (idempotencyKey && this.redisService) {
      const client = this.redisService.getClient();
      const lockKey = `idempotency:cycle:${idempotencyKey}`;
      const acquired = await client.set(lockKey, '1', 'EX', 120, 'NX');
      if (!acquired) {
        return { success: true, message: 'Agent simulation cycle already processed (idempotent).' };
      }
    }

    // Rate limiting check (P1 Item 9)
    if (this.agentEngineService.costControlService && this.redisService) {
      const primaryModel = process.env.LLM_PRIMARY || 'groq/qwen/qwen3.8-27b';
      const client = this.redisService.getClient();
      const tokenKey = `tokens:${primaryModel}`;
      const spent = await client.get(tokenKey);
      if (spent && Number(spent) >= 8000) {
        const ttl = await client.ttl(tokenKey);
        const retryAfter = ttl > 0 ? ttl : 60;
        res.setHeader('Retry-After', String(retryAfter));
        throw new HttpException(
          {
            statusCode: 429,
            message: `RATE_LIMIT_EXCEEDED: Token bucket exhausted for model [${primaryModel}]. 8,000/min ceiling reached.`,
            retryAfter,
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }

    await this.agentEngineService.runAgentCycle(id, req.user.sub);
    return { success: true, message: 'Agent simulation cycle completed successfully.' };
  }

  @UseGuards(JwtAuthGuard, OwnershipGuard)
  @Post('agents/:id/deploy')
  async deploy(
    @Param('id', ParseObjectIdPipe) id: string,
    @Req() req: any,
    @Body(new ZodValidationPipe(DeployAgentSchema)) body: DeployAgentDto,
  ) {
    // Invariant 9: Reject with 400 if body carries a mismatched userId
    if (body.userId && body.userId !== req.user.sub) {
      throw new BadRequestException('userId in request body does not match authenticated user.');
    }

    return this.agentEngineService.deployAgent(id, {
      ...body,
      userId: req.user.sub,
    });
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @Throttle({ default: { limit: 2, ttl: 60000 } })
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
