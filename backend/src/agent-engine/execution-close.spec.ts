import { withTestDb } from '../../test/test-db';
import { setupExecutionFixture } from './execution-fixture';

describe('Execution Rewiring — Close Path & Exact Realized PnL', () => {
  it('open then close at a higher price yields exact positive realized PnL (+1500 cents); no tolerance', async () => {
    await withTestDb(async ({ prisma }) => {
      const { user, agent, market, service, ledgerService } = await setupExecutionFixture(prisma);

      // Pre-create an open position: 100 contracts bought at 65 cents (costMinor = 6500)
      const position = await prisma.position.create({
        data: {
          agentId: agent.id,
          marketId: market.id,
          userId: user.id,
          outcome: 'YES',
          qtyMilli: 100000, // 100 contracts
          costMinor: 6500,  // 6,500 cents ($65.00)
          sizeMinor: 6500,
          averageEntryPriceMillis: 650,
          currentPriceMillis: 650,
          status: 'OPEN',
        },
      });

      // Credit agent cash account with the 6,500 cents cost basis
      const agentCash = await ledgerService.getOrCreateAgentCashAccount(agent.id);
      const { treasury } = await ledgerService.ensurePlatformAccounts();
      await ledgerService.postTransfer(treasury.id, agentCash.id, 6500);

      // Opposite book bid at 80 cents (higher price), available notional 10,000 cents
      const closeSnapshot = {
        marketId: market.id,
        capturedAt: new Date(),
        staleAfterMs: 60000,
        bids: [{ priceMillis: 800, sizeMinor: 10000 }], // 800 mills per contract
        asks: [{ priceMillis: 810, sizeMinor: 10000 }],
      };

      const closeResult = await service.closePosition(position.id, {
        snapshot: closeSnapshot,
        feeBps: 0,
      });

      expect(closeResult.success).toBe(true);
      expect(closeResult.proceedsMinor).toBe(8000);   // 100 contracts * 80 cents = 8,000 cents
      expect(closeResult.costBasisMinor).toBe(6500);  // 6,500 cents
      expect(closeResult.feeMinor).toBe(0);
      // Realized PnL = 8000 - 6500 - 0 = +1500 cents exact
      expect(closeResult.realizedPnLMinor).toBe(1500);

      // Position must be closed
      const reloaded = await prisma.position.findUnique({ where: { id: position.id } });
      expect(reloaded!.status).toBe('CLOSED');
      expect(reloaded!.realizedPnLMinor).toBe(1500);
      expect(reloaded!.costMinor).toBe(0);
      expect(reloaded!.qtyMilli).toBe(0);

      // Trade written
      const closeTrade = await prisma.trade.findFirst({
        where: { agentId: agent.id, marketId: market.id, action: 'SELL_YES' },
      });
      expect(closeTrade).not.toBeNull();
      expect(closeTrade!.pnlMinor).toBe(1500);
      expect(closeTrade!.sizeMinor).toBe(8000);

      // Agent total profit incremented
      const updatedAgent = await prisma.agent.findUnique({ where: { id: agent.id } });
      expect(updatedAgent!.totalProfitMinor).toBe(1500);

      // Invariant: treasuryBalance + pnlAccountBalance === totalClientLiability (PnL is debit-positive EXPENSE)
      const { treasury: tProfit, pnl: pProfit } = await ledgerService.ensurePlatformAccounts('USD');
      const treasuryBal = await ledgerService.balanceOf(tProfit.id);
      const pnlBal = await ledgerService.balanceOf(pProfit.id);
      const totalClientLiability = await ledgerService.totalClientLiability('USD');
      expect(treasuryBal + pnlBal).toBe(totalClientLiability);
    });
  });

  it('open then close at a lower price yields exact negative realized PnL (-1500 cents); no tolerance', async () => {
    await withTestDb(async ({ prisma }) => {
      const { user, agent, market, service, ledgerService } = await setupExecutionFixture(prisma);

      // Pre-create open position: 100 contracts bought at 65 cents (costMinor = 6500)
      const position = await prisma.position.create({
        data: {
          agentId: agent.id,
          marketId: market.id,
          userId: user.id,
          outcome: 'YES',
          qtyMilli: 100000, // 100 contracts
          costMinor: 6500,  // 6,500 cents ($65.00)
          sizeMinor: 6500,
          averageEntryPriceMillis: 650,
          currentPriceMillis: 650,
          status: 'OPEN',
        },
      });

      // Credit agent cash account with the 6,500 cents cost basis
      const agentCash = await ledgerService.getOrCreateAgentCashAccount(agent.id);
      const { treasury } = await ledgerService.ensurePlatformAccounts();
      await ledgerService.postTransfer(treasury.id, agentCash.id, 6500);

      // Opposite book bid at 50 cents (lower price), available notional 10,000 cents
      const closeSnapshot = {
        marketId: market.id,
        capturedAt: new Date(),
        staleAfterMs: 60000,
        bids: [{ priceMillis: 500, sizeMinor: 10000 }], // 500 mills per contract
        asks: [{ priceMillis: 510, sizeMinor: 10000 }],
      };

      const closeResult = await service.closePosition(position.id, {
        snapshot: closeSnapshot,
        feeBps: 0,
      });

      expect(closeResult.success).toBe(true);
      expect(closeResult.proceedsMinor).toBe(5000);   // 100 contracts * 50 cents = 5,000 cents
      expect(closeResult.costBasisMinor).toBe(6500);  // 6,500 cents
      expect(closeResult.feeMinor).toBe(0);
      // Realized PnL = 5000 - 6500 - 0 = -1500 cents exact
      expect(closeResult.realizedPnLMinor).toBe(-1500);

      // Position must be closed
      const reloaded = await prisma.position.findUnique({ where: { id: position.id } });
      expect(reloaded!.status).toBe('CLOSED');
      expect(reloaded!.realizedPnLMinor).toBe(-1500);
      expect(reloaded!.costMinor).toBe(0);
      expect(reloaded!.qtyMilli).toBe(0);

      // Trade written
      const closeTrade = await prisma.trade.findFirst({
        where: { agentId: agent.id, marketId: market.id, action: 'SELL_YES' },
      });
      expect(closeTrade).not.toBeNull();
      expect(closeTrade!.pnlMinor).toBe(-1500);
      expect(closeTrade!.sizeMinor).toBe(5000);
      expect(closeTrade!.filledNotionalMinor).toBe(5000);
      expect(closeTrade!.filledNotionalMinor <= closeTrade!.sizeMinor).toBe(true);

      // Agent total profit decremented
      const updatedAgent = await prisma.agent.findUnique({ where: { id: agent.id } });
      expect(updatedAgent!.totalProfitMinor).toBe(-1500);

      // Invariant: treasuryBalance + pnlAccountBalance === totalClientLiability (PnL is debit-positive EXPENSE)
      const { treasury: tLoss, pnl: pLoss } = await ledgerService.ensurePlatformAccounts('USD');
      const tBal = await ledgerService.balanceOf(tLoss.id);
      const pBal = await ledgerService.balanceOf(pLoss.id);
      const totalClientLiability = await ledgerService.totalClientLiability('USD');
      expect(tBal + pBal).toBe(totalClientLiability);
    });
  });
});
