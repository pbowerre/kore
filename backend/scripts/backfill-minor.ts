import { PrismaClient } from '@prisma/client';
import { toMinor, toMillis } from '../src/common/money';

const prisma = new PrismaClient();

async function backfillBatch<T extends { id: string }>(
  modelName: string,
  fetchFn: (skip: number, take: number) => Promise<T[]>,
  updateFn: (item: T) => Promise<unknown>,
  batchSize = 500,
): Promise<number> {
  let skip = 0;
  let totalProcessed = 0;

  while (true) {
    const items = await fetchFn(skip, batchSize);
    if (items.length === 0) break;

    for (const item of items) {
      await updateFn(item);
      totalProcessed++;
    }

    skip += items.length;
    console.log(`[Backfill] ${modelName}: processed ${totalProcessed} records...`);
  }

  return totalProcessed;
}

export async function runBackfill(force = false): Promise<Record<string, number>> {
  console.log('--- Starting Money Minor Units Backfill (migration:minor:v1) ---');

  // 1. Idempotency Guard
  const existingMarker = await prisma.migrationRecord.findUnique({
    where: { key: 'migration:minor:v1' },
  });

  if (existingMarker && !force) {
    console.log(
      `[Guard] Migration "migration:minor:v1" was already applied at ${existingMarker.appliedAt.toISOString()}. ` +
      `Aborting execution to prevent duplicate processing. Pass --force to override.`
    );
    return (existingMarker.details as Record<string, number>) || {};
  }

  const counts: Record<string, number> = {};

  // 2. Users
  counts.users = await backfillBatch(
    'User',
    (skip, take) => prisma.user.findMany({ skip, take }),
    (u) =>
      prisma.user.update({
        where: { id: u.id },
        data: {
          testBalanceMinor: toMinor(u.testBalance),
          liveBalanceMinor: toMinor(u.liveBalance),
          creatorEarningsMinor: toMinor(u.creatorEarnings),
        },
      }),
  );

  // 3. Wallets
  counts.wallets = await backfillBatch(
    'Wallet',
    (skip, take) => prisma.wallet.findMany({ skip, take }),
    (w) =>
      prisma.wallet.update({
        where: { id: w.id },
        data: {
          balanceMinor: toMinor(w.balance),
        },
      }),
  );

  // 4. Agents
  counts.agents = await backfillBatch(
    'Agent',
    (skip, take) => prisma.agent.findMany({ skip, take }),
    (a) =>
      prisma.agent.update({
        where: { id: a.id },
        data: {
          totalProfitMinor: toMinor(a.totalProfit),
        },
      }),
  );

  // 5. AgentRiskConfig
  counts.riskConfigs = await backfillBatch(
    'AgentRiskConfig',
    (skip, take) => prisma.agentRiskConfig.findMany({ skip, take }),
    (r) =>
      prisma.agentRiskConfig.update({
        where: { id: r.id },
        data: {
          maxPositionSizeMinor: toMinor(r.maxPositionSize),
          maxDailyLossMinor: toMinor(r.maxDailyLoss),
        },
      }),
  );

  // 6. Markets
  counts.markets = await backfillBatch(
    'Market',
    (skip, take) => prisma.market.findMany({ skip, take }),
    (m) =>
      prisma.market.update({
        where: { id: m.id },
        data: {
          yesPriceMillis: toMillis(m.yesPrice),
          noPriceMillis: toMillis(m.noPrice),
          volumeUsd: Math.round(m.volume),
          liquidityUsd: Math.round(m.liquidity),
        },
      }),
  );

  // 7. MarketSnapshots
  counts.marketSnapshots = await backfillBatch(
    'MarketSnapshot',
    (skip, take) => prisma.marketSnapshot.findMany({ skip, take }),
    (s) =>
      prisma.marketSnapshot.update({
        where: { id: s.id },
        data: {
          yesPriceMillis: toMillis(s.yesPrice),
          noPriceMillis: toMillis(s.noPrice),
          volumeUsd: Math.round(s.volume),
          liquidityUsd: Math.round(s.liquidity),
        },
      }),
  );

  // 8. TradeProposals
  counts.tradeProposals = await backfillBatch(
    'TradeProposal',
    (skip, take) => prisma.tradeProposal.findMany({ skip, take }),
    (p) =>
      prisma.tradeProposal.update({
        where: { id: p.id },
        data: {
          suggestedSizeMinor: toMinor(p.suggestedSize),
        },
      }),
  );

  // 9. Trades
  counts.trades = await backfillBatch(
    'Trade',
    (skip, take) => prisma.trade.findMany({ skip, take }),
    (t) =>
      prisma.trade.update({
        where: { id: t.id },
        data: {
          sizeMinor: toMinor(t.size),
          priceMillis: toMillis(t.price),
          pnlMinor: t.pnl !== null && t.pnl !== undefined ? toMinor(t.pnl) : 0,
        },
      }),
  );

  // 10. Positions
  counts.positions = await backfillBatch(
    'Position',
    (skip, take) => prisma.position.findMany({ skip, take }),
    (pos) =>
      prisma.position.update({
        where: { id: pos.id },
        data: {
          sizeMinor: toMinor(pos.size),
          averageEntryPriceMillis: toMillis(pos.averageEntryPrice),
          currentPriceMillis: toMillis(pos.currentPrice),
          unrealizedPnLMinor: toMinor(pos.unrealizedPnL),
          realizedPnLMinor: toMinor(pos.realizedPnL),
        },
      }),
  );

  // Record migration completion marker
  await prisma.migrationRecord.upsert({
    where: { key: 'migration:minor:v1' },
    update: { appliedAt: new Date(), details: counts },
    create: { key: 'migration:minor:v1', details: counts },
  });

  console.log('--- Money Minor Units Backfill Completed Successfully ---');
  console.log(JSON.stringify(counts, null, 2));

  return counts;
}

if (require.main === module) {
  const force = process.argv.includes('--force');
  runBackfill(force)
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[Backfill Error]', err);
      process.exit(1);
    });
}
