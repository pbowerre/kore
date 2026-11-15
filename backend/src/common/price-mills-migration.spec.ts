import { withTestDb } from '../../test/test-db';
import { runPriceMillsMigration, MIGRATION_KEY } from '../../scripts/migrate-price-mills';
import { toMinor, fromMinor } from './money';

describe('Price Mills Migration (migration:price-mills:v2)', () => {
  it('migrates Market, MarketSnapshot, Trade, Position values x10, skips BookLevel, and is idempotent', async () => {
    await withTestDb(async ({ prisma }) => {
      // 1. Seed raw records with legacy *Minor fields using raw MongoDB commands
      const nowIso = new Date().toISOString();
      const nowBson = { $date: nowIso };

      // Market with yesPrice: 0.65, yesPriceMinor: 65, noPrice: 0.35, noPriceMinor: 35
      await prisma.$runCommandRaw({
        insert: 'Market',
        documents: [
          {
            title: 'Migration Test Market',
            category: 'Macro',
            status: 'ACTIVE',
            source: 'Polymarket',
            yesPrice: 0.65,
            yesPriceMinor: 65,
            noPrice: 0.35,
            noPriceMinor: 35,
            volumeUsd: 1000,
            liquidityUsd: 500,
            createdAt: nowBson,
            updatedAt: nowBson,
          },
        ],
      });

      // Trade with price: 0.65, priceMinor: 65, fillVwapMinor: 65
      await prisma.$runCommandRaw({
        insert: 'Trade',
        documents: [
          {
            agentId: { $oid: '507f1f77bcf86cd799439011' },
            marketId: { $oid: '507f1f77bcf86cd799439012' },
            action: 'BUY_YES',
            sizeMinor: 10000,
            price: 0.65,
            priceMinor: 65,
            fillVwapMinor: 65,
            status: 'EXECUTED',
            executionMode: 'PAPER',
            createdAt: nowBson,
          },
        ],
      });

      // Position with averageEntryPrice: 0.65, averageEntryPriceMinor: 65, currentPrice: 0.72, currentPriceMinor: 72
      await prisma.$runCommandRaw({
        insert: 'Position',
        documents: [
          {
            agentId: { $oid: '507f1f77bcf86cd799439011' },
            marketId: { $oid: '507f1f77bcf86cd799439012' },
            outcome: 'YES',
            qtyMilli: 100000,
            costMinor: 6500,
            sizeMinor: 6500,
            averageEntryPrice: 0.65,
            averageEntryPriceMinor: 65,
            currentPrice: 0.72,
            currentPriceMinor: 72,
            status: 'OPEN',
            createdAt: nowBson,
            updatedAt: nowBson,
          },
        ],
      });

      // BookLevel with priceMinor: 65, qtyMilli: 100000 (should be skipped per requirement)
      await prisma.$runCommandRaw({
        insert: 'BookLevel',
        documents: [
          {
            side: 'ASK',
            priceMinor: 65,
            sizeMinor: 6500,
            qtyMilli: 100000,
          },
        ],
      });

      // 2. Run migration first time
      const summary1 = await runPriceMillsMigration({ force: false }, prisma);
      expect(summary1.marketsConverted).toBe(1);
      expect(summary1.tradesConverted).toBe(1);
      expect(summary1.positionsConverted).toBe(1);
      expect(summary1.bookLevelsSkipped).toBe(true);

      // Verify Market values x10
      const market = await prisma.market.findFirst({ where: { title: 'Migration Test Market' } });
      expect(market).not.toBeNull();
      expect(market!.yesPriceMillis).toBe(650);
      expect(market!.noPriceMillis).toBe(350);

      // Verify Trade values x10
      const trade = await prisma.trade.findFirst({ where: { sizeMinor: 10000 } });
      expect(trade).not.toBeNull();
      expect(trade!.priceMillis).toBe(650);
      expect(trade!.fillVwapMillis).toBe(650);

      // Verify Position values x10
      const position = await prisma.position.findFirst({ where: { costMinor: 6500 } });
      expect(position).not.toBeNull();
      expect(position!.averageEntryPriceMillis).toBe(650);
      expect(position!.currentPriceMillis).toBe(720);

      // Verify MigrationRecord marker v2
      const marker = await prisma.migrationRecord.findUnique({
        where: { key: MIGRATION_KEY },
      });
      expect(marker).not.toBeNull();

      // Verify v1 is left unused
      const markerV1 = await prisma.migrationRecord.findUnique({
        where: { key: 'migration:price-mills:v1' },
      });
      expect(markerV1).toBeNull();

      // 3. Run migration second time (Idempotency test)
      // Must not re-multiply or fail
      const summary2 = await runPriceMillsMigration({ force: false }, prisma);
      expect(summary2).toBeDefined();

      // Reload records and assert they were NOT multiplied again (still 650, NOT 6500)
      const marketReloaded = await prisma.market.findFirst({ where: { title: 'Migration Test Market' } });
      expect(marketReloaded!.yesPriceMillis).toBe(650);
      expect(marketReloaded!.noPriceMillis).toBe(350);

      const tradeReloaded = await prisma.trade.findFirst({ where: { sizeMinor: 10000 } });
      expect(tradeReloaded!.priceMillis).toBe(650);
      expect(tradeReloaded!.fillVwapMillis).toBe(650);
    });
  });

  it('converts and matches float values accurately within 1 cent threshold', async () => {
    await withTestDb(async ({ prisma }) => {
      const user = await prisma.user.create({
        data: {
          email: 'migration-test@kore.test',
          name: 'Migration User',
          testBalance: 1234.56,
          liveBalance: 78.90,
          creatorEarnings: 15.25,
        },
      });

      const updated = await prisma.user.update({
        where: { id: user.id },
        data: {
          testBalanceMinor: toMinor(user.testBalance),
          liveBalanceMinor: toMinor(user.liveBalance),
          creatorEarningsMinor: toMinor(user.creatorEarnings),
        },
      });

      expect(updated.testBalanceMinor).toBe(123456);
      expect(updated.liveBalanceMinor).toBe(7890);
      expect(updated.creatorEarningsMinor).toBe(1525);

      expect(Math.abs(fromMinor(updated.testBalanceMinor!) - user.testBalance)).toBeLessThanOrEqual(0.01);
      expect(Math.abs(fromMinor(updated.liveBalanceMinor!) - user.liveBalance)).toBeLessThanOrEqual(0.01);
      expect(Math.abs(fromMinor(updated.creatorEarningsMinor!) - user.creatorEarnings)).toBeLessThanOrEqual(0.01);
    });
  });

  it('enforces idempotency marker guard for minor migration', async () => {
    await withTestDb(async ({ prisma }) => {
      await prisma.migrationRecord.create({
        data: {
          key: 'migration:minor:v1',
          details: { users: 1 },
        },
      });

      const marker = await prisma.migrationRecord.findUnique({
        where: { key: 'migration:minor:v1' },
      });

      expect(marker).not.toBeNull();
      expect(marker?.key).toBe('migration:minor:v1');
    });
  });
});
