import { withTestDb } from '../../test/test-db';
import { setupExecutionFixture } from './execution-fixture';

describe('Execution Rewiring — Fill Path, Cost Minor & Size Splitting', () => {
  it('executes fill, posts cash from filledNotionalMinor, and records costMinor from the same value (assert costMinor === filledNotionalMinor <= sizeMinor)', async () => {
    await withTestDb(async ({ prisma }) => {
      const { user, agent, market, service, ledgerService } = await setupExecutionFixture(prisma);

      jest.spyOn(service as any, 'generateAgentReasoningWithLLM').mockResolvedValue('Deterministic edge rationale');

      const result = await service.runAgentCycle(agent.id, user.id, 100);
      expect(result?.success).toBe(true);

      const position = await prisma.position.findFirst({
        where: { agentId: agent.id, marketId: market.id, status: 'OPEN' },
      });
      expect(position).not.toBeNull();

      const trade = await prisma.trade.findFirst({
        where: { agentId: agent.id, marketId: market.id },
      });
      expect(trade).not.toBeNull();

      // Execution will post cash from filledNotionalMinor and record costMinor from the same value
      // Assert they are equal
      expect(position!.costMinor).toBe(trade!.filledNotionalMinor);
      expect(position!.costMinor).toBe(10000); // 10,000 cents ($100.00)
      expect(trade!.filledNotionalMinor).toBe(10000);
      expect(trade!.sizeMinor).toBe(10000); // requested sizeMinor
      expect(trade!.filledNotionalMinor <= trade!.sizeMinor).toBe(true);

      // Assert averageEntryPriceMillis is derived: (costMinor * 10000) / qtyMilli
      const derivedAvgCost = Math.round((position!.costMinor * 10000) / position!.qtyMilli);
      expect(position!.averageEntryPriceMillis).toBe(derivedAvgCost);
      expect(position!.averageEntryPriceMillis).toBe(650);

      // Assert ledger balance reflects the posted filledNotionalMinor
      const userCash = await ledgerService.getOrCreateUserCashAccount(user.id);
      const userBal = await ledgerService.balanceOf(userCash.id);
      expect(userBal).toBe(1000000 - 10000); // 990,000 cents
    });
  });

  it('splits Trade.sizeMinor (requested) from filledNotionalMinor (actual) and proves partial fill leaves sizeMinor unchanged', async () => {
    await withTestDb(async ({ prisma }) => {
      const { user, agent, market, service } = await setupExecutionFixture(prisma);

      jest.spyOn(service as any, 'generateAgentReasoningWithLLM').mockResolvedValue('Partial fill rationale');

      // Order book with limited ask depth of only 4,000 cents ($40.00)
      // Requested size is 10,000 cents ($100.00)
      const partialSnapshot = {
        marketId: market.id,
        capturedAt: new Date(),
        staleAfterMs: 60000,
        bids: [{ priceMillis: 640, sizeMinor: 50000 }],
        asks: [{ priceMillis: 650, sizeMinor: 4000 }], // only 4,000 cents available
      };

      const result = await service.runAgentCycle(agent.id, user.id, 100, {
        proposalOverride: {
          marketId: market.id,
          action: 'BUY_YES',
          estimatedProbability: 0.85,
          confidence: 85.0,
          suggestedSizeMinor: 10000, // Requested: 10,000 cents
          snapshotInput: partialSnapshot,
        },
      });
      expect(result?.success).toBe(true);

      const trade = await prisma.trade.findFirst({
        where: { agentId: agent.id, marketId: market.id },
        orderBy: { createdAt: 'desc' },
      });
      expect(trade).not.toBeNull();

      // Requested sizeMinor remains unchanged at 10,000 cents
      expect(trade!.sizeMinor).toBe(10000);
      // Actual filledNotionalMinor is the filled portion: 4,000 cents
      expect(trade!.filledNotionalMinor).toBe(4000);
      // Invariant: filledNotionalMinor <= sizeMinor
      expect(trade!.filledNotionalMinor <= trade!.sizeMinor).toBe(true);
      expect(trade!.partial).toBe(true);

      // Position cost basis matches filledNotionalMinor
      const position = await prisma.position.findFirst({
        where: { agentId: agent.id, marketId: market.id, status: 'OPEN' },
      });
      expect(position!.costMinor).toBe(4000);
      expect(position!.costMinor).toBe(trade!.filledNotionalMinor);
    });
  });
});
