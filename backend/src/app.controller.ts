import { Controller, Get, HttpException, HttpStatus, Optional } from '@nestjs/common';
import { AppService } from './app.service';
import { PrismaService } from './prisma/prisma.service';
import { RedisService } from './redis/redis.service';
import { CycleQueueService } from './agent-engine/cycle-queue.service';
import { defaultHostCircuitBreaker } from './common/circuit-breaker';

@Controller()
export class AppController {
  constructor(
    private readonly appService: AppService,
    private readonly prisma: PrismaService,
    private readonly redisService: RedisService,
    @Optional() private readonly cycleQueueService?: CycleQueueService,
  ) {}

  @Get()
  getHello(): string {
    return this.appService.getHello();
  }

  @Get('healthz')
  async getHealthz() {
    const breakers = defaultHostCircuitBreaker.getAllHostStates();

    // 1. Check Database ping
    let dbStatus: 'up' | 'down' = 'down';
    try {
      await this.prisma.$runCommandRaw({ ping: 1 });
      dbStatus = 'up';
    } catch {
      dbStatus = 'down';
    }

    // 2. Check Redis ping (fails fast within 80ms)
    let redisStatus: 'up' | 'down' = 'down';
    try {
      const pong = await this.redisService.ping(80);
      if (pong === 'PONG') {
        redisStatus = 'up';
      }
    } catch {
      redisStatus = 'down';
    }

    // 3. Check Queue depth
    const queueDepth = this.cycleQueueService
      ? await this.cycleQueueService.getQueueDepth()
      : 0;

    // If either DB or Redis is down, return 503 Service Unavailable
    if (dbStatus === 'down' || redisStatus === 'down') {
      throw new HttpException(
        {
          status: 'error',
          db: dbStatus,
          redis: redisStatus,
          queueDepth,
          breakers,
        },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    return {
      status: 'ok',
      db: dbStatus,
      redis: redisStatus,
      queueDepth,
      breakers,
    };
  }
}
