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
    this.logger.log(
      'Registered scheduled job: SchedulerService.pruneHistoricalOrderbooksAndLogs (@Cron every 15m)',
    );
    // Run an initial non-blocking prune shortly after boot to clear any backlog
    setTimeout(() => {
      this.pruneHistoricalOrderbooksAndLogs().catch((err: any) => {
        this.logger.warn(`Initial book/log prune skipped: ${err?.message}`);
      });
    }, 10_000);
  }

  /**
   * Prunes expired orderbook snapshots/levels (>15 min) and old audit/proposal logs (>48h)
   * so MongoDB storage stays bounded.
   */
  @Cron('*/15 * * * *')
  async pruneHistoricalOrderbooksAndLogs(now: Date = new Date()) {
    const snapshotCutoff = new Date(now.getTime() - 15 * 60 * 1000);
    const logCutoff = new Date(now.getTime() - 48 * 60 * 60 * 1000);

    let totalLevelsDeleted = 0;
    let totalSnapshotsDeleted = 0;

    // Batch-delete old BookSnapshots and their BookLevels
    while (true) {
      const oldSnapshots = await this.prisma.bookSnapshot.findMany({
        where: { capturedAt: { lt: snapshotCutoff } },
        select: { id: true },
        take: 250,
      });
      if (oldSnapshots.length === 0) break;

      const ids = oldSnapshots.map((s) => s.id);
      const deletedLevels = await this.prisma.bookLevel.deleteMany({
        where: {
          OR: [
            { snapshotBidId: { in: ids } },
            { snapshotAskId: { in: ids } },
          ],
        },
      });
      const deletedSnapshots = await this.prisma.bookSnapshot.deleteMany({
        where: { id: { in: ids } },
      });

      totalLevelsDeleted += deletedLevels.count;
      totalSnapshotsDeleted += deletedSnapshots.count;

      if (oldSnapshots.length < 250) break;
    }

    const deletedEvents = await this.prisma.reasoningEvent.deleteMany({
      where: { createdAt: { lt: logCutoff } },
    });
    const deletedProposals = await this.prisma.tradeProposal.deleteMany({
      where: {
        createdAt: { lt: logCutoff },
        status: { in: ['REJECTED', 'FAILED'] },
      },
    });

    if (
      totalLevelsDeleted > 0 ||
      totalSnapshotsDeleted > 0 ||
      deletedEvents.count > 0 ||
      deletedProposals.count > 0
    ) {
      this.logger.log(
        `Pruned ${totalSnapshotsDeleted} BookSnapshots, ${totalLevelsDeleted} BookLevels, ${deletedEvents.count} ReasoningEvents, ${deletedProposals.count} rejected/failed TradeProposals.`,
      );
    }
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
