import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { getUtcDateKey } from '../config/tiers';

@Injectable()
export class SchedulerService implements OnModuleInit {
  private readonly logger = new Logger(SchedulerService.name);

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    this.logger.log(
      'Registered scheduled job: SchedulerService.resetDailyTrades (@Cron daily midnight UTC)',
    );
  }

  /**
   * Daily rollover job: resets User.tradesToday to 0 at UTC midnight.
   */
  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT, { timeZone: 'UTC' })
  async resetDailyTrades(now: Date = new Date()) {
    const utcDateKey = getUtcDateKey(now);
    const result = await this.prisma.user.updateMany({
      data: { tradesToday: 0 },
    });
    this.logger.log(
      `Reset tradesToday to 0 for ${result.count} users at UTC midnight (${utcDateKey})`,
    );
    return result;
  }
}
