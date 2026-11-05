import { withTestDb } from '../../test/test-db';
import { setupExecutionFixture } from './execution-fixture';

describe('Execution Rewiring — Invariant & Mark-to-Market Reconciliation', () => {
  it('asserts treasuryBalance + pnlAccountBalance === totalClientLiability across every funding path', async () => {
    await withTestDb(async ({ prisma }) => {
      const { user, ledgerService } = await setupExecutionFixture(prisma);

      const assertInvariant = async () => {
        const { treasury, pnl } = await ledgerService.ensurePlatformAccounts('USD');
        const tBal = await ledgerService.balanceOf(treasury.id);
        const pBal = await ledgerService.balanceOf(pnl.id);
        const cLiability = await ledgerService.totalClientLiability('USD');
        expect(tBal + pBal).toBe(cLiability);
      };

      // 1. Initial funding from fixture setup (deposit 1,000,000 cents)
      await assertInvariant();

      // 2. Perform funding sequence
      await ledgerService.deposit(user.id, 5000);
      await ledgerService.withdraw(user.id, 2000);
      await ledgerService.adminAdjustBalance(user.id, 1500, 'Bonus award');
      await ledgerService.adminAdjustBalance(user.id, -500, 'Fee adjustment');

      // Assert invariant at completion of funding sequence
      await assertInvariant();
    });
  });

  it('asserts the invariant treasuryBalance + pnlAccountBalance === totalClientLiability while a position is open (non-zero agent-cash leg)', async () => {
    await withTestDb(async ({ prisma }) => {
      const { user, agent, market, service, ledgerService } = await setupExecutionFixture(prisma);

      jest.spyOn(service as any, 'generateAgentReasoningWithLLM').mockResolvedValue('Open position invariant rationale');

      // Check initial invariant before trade
      const { treasury: tInit, pnl: pInit } = await ledgerService.ensurePlatformAccounts('USD');
      const tBalInit = await ledgerService.balanceOf(tInit.id);
      const pBalInit = await ledgerService.balanceOf(pInit.id);
      const cLiabInit = await ledgerService.totalClientLiability('USD');
      expect(tBalInit + pBalInit).toBe(cLiabInit);

      // Open a position via execution fill with non-zero cost basis (10,000 cents)
      const fillProposalId = `open-inv-${Date.now()}`;
      await ledgerService.postExecutionFill({
        userId: user.id,
        agentId: agent.id,
        proposalId: fillProposalId,
        filledNotionalMinor: 10000,
        feeMinor: 0,
      });

      const openPos = await prisma.position.create({
        data: {
          agentId: agent.id,
          marketId: market.id,
          userId: user.id,
          outcome: 'YES',
          qtyMilli: 153846,
          costMinor: 10000,
          sizeMinor: 10000,
          averageEntryPriceMillis: 650,
          currentPriceMillis: 650,
          status: 'OPEN',
        },
      });
      expect(openPos.status).toBe('OPEN');
      expect(openPos.costMinor).toBe(10000);

      // Verify the agent-cash leg is strictly non-zero
      const agentCash = await ledgerService.getOrCreateAgentCashAccount(agent.id, 'USD');
      const agentCashBal = await ledgerService.balanceOf(agentCash.id);
      expect(agentCashBal).toBe(10000);
      expect(agentCashBal).toBeGreaterThan(0);

      // Assert invariant while position is OPEN
      const { treasury, pnl } = await ledgerService.ensurePlatformAccounts('USD');
      const tBal = await ledgerService.balanceOf(treasury.id);
      const pBal = await ledgerService.balanceOf(pnl.id);
      const totalClientLiability = await ledgerService.totalClientLiability('USD');

      // Platform assets + expense equals total client liability (User cash + Agent cash)
      expect(tBal + pBal).toBe(totalClientLiability);
      expect(await ledgerService.sumAllBalances()).toBe(0);
    });
  });

  it('recomputes unrealizedPnLMinor from qtyMilli and current best bid, and reconcile checks position cost against ledger spend', async () => {
    await withTestDb(async ({ prisma }) => {
      const { user, agent, market, service, ledgerService } = await setupExecutionFixture(prisma);

      // Create open position: 100 contracts at 65 cents = 6500 cents cost
      const position = await prisma.position.create({
        data: {
          agentId: agent.id,
          marketId: market.id,
          userId: user.id,
          outcome: 'YES',
          qtyMilli: 100000, // 100 contracts
          costMinor: 6500,
          sizeMinor: 6500,
          averageEntryPriceMillis: 650,
          currentPriceMillis: 650,
          unrealizedPnLMinor: 0,
          status: 'OPEN',
        },
      });

      // Fund agent cash account with exact position costMinor
      const agentCash = await ledgerService.getOrCreateAgentCashAccount(agent.id);
      const { treasury } = await ledgerService.ensurePlatformAccounts();
      await ledgerService.postTransfer(treasury.id, agentCash.id, 6500);

      // Mark-to-market at current best bid = 720 mills ($0.72)
      // Current notional = 100 * 72 = 7,200 cents
      // Unrealized PnL = 7200 - 6500 = +700 cents
      const mtmResult = await service.markToMarket(position.id, 720);
      expect(mtmResult.unrealizedPnLMinor).toBe(700);

      const updatedPos = await prisma.position.findUnique({ where: { id: position.id } });
      expect(updatedPos!.unrealizedPnLMinor).toBe(700);
      expect(updatedPos!.currentPriceMillis).toBe(720);

      // Reconcile checks position cost against agent cash ledger spend
      const report = await ledgerService.reconcile();
      expect(report.mismatchCount).toBe(0);
      expect(report.positionMismatches).toBeDefined();
      // Agent balance (6500) matches position cost (6500), so delta = 0 and no position mismatches
      expect(report.positionMismatches!.length).toBe(0);
    });
  });
});
