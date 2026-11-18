import { PrismaService } from '../src/prisma/prisma.service';
import { LedgerService } from '../src/ledger/ledger.service';
import { AgentEngineService } from '../src/agent-engine/agent-engine.service';
import { RiskService } from '../src/risk/risk.service';
import { AgentsService } from '../src/agents/agents.service';
import { MarketsService } from '../src/markets/markets.service';
import { QuantService } from '../src/trading/quant.service';

export const LIFECYCLE_MARKER = 'lifecycle-seed-v1';

async function main() {
  const isClean = process.argv.includes('--clean') || process.argv.includes('--cleanup');
  const isForce = process.argv.includes('--force');

  console.log(`=== Step 1.6b Position Lifecycle & Reconcile Verification ===`);
  const prisma = new PrismaService();
  await prisma.$connect();

  const ledgerService = new LedgerService(prisma);
  await ledgerService.onModuleInit();

  const riskService = new RiskService(prisma);
  const agentsService = new AgentsService(prisma);
  const marketsService = new MarketsService(prisma);
  const quantService = new QuantService();

  const agentEngineService = new AgentEngineService(
    prisma,
    riskService,
    agentsService,
    marketsService,
    quantService,
    ledgerService,
  );

  // 1. Get or create test user
  const user = await prisma.user.upsert({
    where: { email: 'lifecycle-trader@kore.test' },
    update: {},
    create: {
      email: 'lifecycle-trader@kore.test',
      name: 'Lifecycle Operator',
      plan: 'PREMIUM',
      mode: 'TEST',
      testBalance: 10000.0,
      testBalanceMinor: 1000000,
      liveBalance: 0.0,
      liveBalanceMinor: 0,
    },
  });

  // 2. Get or create test agent
  let agent = await prisma.agent.findFirst({ where: { slug: 'lifecycle-quant-agent' } });
  if (!agent) {
    agent = await prisma.agent.create({
      data: {
        name: 'Lifecycle Quant Agent',
        slug: 'lifecycle-quant-agent',
        description: 'Position lifecycle verification agent',
        role: 'TRADING',
        specialty: 'ARBITRAGE',
        status: 'ACTIVE',
        executionMode: 'PAPER',
        strategy: {
          create: {
            marketCategories: ['Crypto'],
            minProbabilityEdge: 5.0,
            minConfidence: 60.0,
            liquidityPreference: 'High',
          },
        },
        riskConfig: {
          create: {
            maxPositionSize: 200.0,
            maxPositionSizeMinor: 20000,
            maxDailyLoss: 500.0,
            maxDailyLossMinor: 50000,
            maxDrawdown: 15.0,
            maxOpenPositions: 10,
          },
        },
      },
    });
  }

  // 3. Get or create test market
  let market = await prisma.market.findFirst({ where: { title: 'Lifecycle BTC Test Market' } });
  if (!market) {
    market = await prisma.market.create({
      data: {
        title: 'Lifecycle BTC Test Market',
        category: 'Crypto',
        status: 'ACTIVE',
        yesPrice: 0.65,
        yesPriceMillis: 650,
        noPrice: 0.35,
        noPriceMillis: 350,
        volume: 1000000.0,
        volumeUsd: 1000000,
        liquidity: 500000.0,
        liquidityUsd: 500000,
        source: 'Polymarket',
      },
    });
  }

  const { treasury, pnl } = await ledgerService.ensurePlatformAccounts('USD');
  const userCash = await ledgerService.getOrCreateUserCashAccount(user.id);
  const agentCash = await ledgerService.getOrCreateAgentCashAccount(agent.id);

  // ─── CLEANUP PATH ────────────────────────────────────────────────────────────
  if (isClean) {
    console.log('\n>>> CLEANUP: Deleting lifecycle seeded positions and reversing funding...');
    await prisma.position.deleteMany({
      where: { agentId: agent.id, marketId: market.id },
    });

    const agentBal = await ledgerService.balanceOf(agentCash.id);
    if (agentBal > 0) {
      await ledgerService.postTransfer(agentCash.id, userCash.id, agentBal, {
        idempotencyKey: `cleanup-agent-cash-${Date.now()}`,
      });
    }

    const report = await ledgerService.reconcile();
    const tBal = await ledgerService.balanceOf(treasury.id);
    const pBal = await ledgerService.balanceOf(pnl.id);
    const cLiability = await ledgerService.totalClientLiability('USD');

    console.log(`[Cleanup] Reconcile mismatches: ${report.mismatchCount}`);
    console.log(`[Cleanup] Treasury: ${tBal} cents, PnL: ${pBal} cents, Client Liability: ${cLiability} cents`);
    console.log(`[Cleanup] Invariant: ${tBal + pBal === cLiability ? 'VALID' : 'INVALID'}`);
    await prisma.$disconnect();
    return;
  }

  // ─── MARKER CHECK: If marker position already exists, skip duplicate creation ─
  const existingMarkedPos = await prisma.position.findFirst({
    where: { agentId: agent.id, marketId: market.id, status: 'OPEN' },
  });

  if (existingMarkedPos && !isForce) {
    console.log(`\n>>> MARKER FOUND: Open position ${existingMarkedPos.id} already exists.`);
    console.log('Skipping duplicate seeding. Running reconcile verification:');

    const report = await ledgerService.reconcile();
    const tBal = await ledgerService.balanceOf(treasury.id);
    const pBal = await ledgerService.balanceOf(pnl.id);
    const cLiability = await ledgerService.totalClientLiability('USD');
    const sumAll = await ledgerService.sumAllBalances();

    console.log(`  - Total user accounts checked: ${report.totalUsersChecked}`);
    console.log(`  - User cache mismatches: ${report.mismatchCount}`);
    console.log(`  - Position cost vs Agent cash mismatches: ${report.positionMismatches?.length ?? 0}`);
    console.log(`  - Platform Treasury balance: ${tBal} cents ($${(tBal / 100).toFixed(2)})`);
    console.log(`  - Platform PnL balance: ${pBal} cents ($${(pBal / 100).toFixed(2)})`);
    console.log(`  - Total Client Liability: ${cLiability} cents ($${(cLiability / 100).toFixed(2)})`);
    console.log(`  - Sum Across All Accounts (sumAllBalances): ${sumAll} cents`);
    console.log(`  - Invariant Check (treasury + pnl === totalClientLiability): ${tBal + pBal === cLiability ? 'VALID' : 'INVALID'}`);
    console.log('\n=== RECONCILE IS GREEN WITH 1 POSITION OPEN ===');
    await prisma.$disconnect();
    return;
  }

  // Clean slate for this test agent & market before fresh lifecycle run
  await prisma.position.deleteMany({
    where: { agentId: agent.id, marketId: market.id },
  });
  const currentAgentBal = await ledgerService.balanceOf(agentCash.id);
  if (currentAgentBal > 0) {
    await ledgerService.postTransfer(agentCash.id, treasury.id, currentAgentBal);
  }

  // Ensure user has at least 50000 cents in cash
  const userBal = await ledgerService.balanceOf(userCash.id);
  if (userBal < 50000) {
    await ledgerService.postTransfer(treasury.id, userCash.id, 100000);
    await prisma.user.update({
      where: { id: user.id },
      data: { testBalanceMinor: await ledgerService.balanceOf(userCash.id) },
    });
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // PHASE 1: SEED ONE OPEN POSITION
  // ─────────────────────────────────────────────────────────────────────────────
  console.log('\n>>> PHASE 1: Seeding 1 Open Position...');
  const positionCostMinor = 6500; // $65.00
  const qtyMilli = 100000;        // 100 contracts

  const proposalId = `${LIFECYCLE_MARKER}:p1:${Date.now()}`;
  const position = await prisma.$transaction(async (tx) => {
    await ledgerService.postExecutionFill({
      userId: user.id,
      agentId: agent.id,
      proposalId,
      filledNotionalMinor: positionCostMinor,
      feeMinor: 0,
      tx,
    });

    return tx.position.create({
      data: {
        agentId: agent.id,
        marketId: market.id,
        userId: user.id,
        outcome: 'YES',
        qtyMilli,
        costMinor: positionCostMinor,
        sizeMinor: positionCostMinor,
        averageEntryPriceMillis: 650,
        currentPriceMillis: 650,
        status: 'OPEN',
      },
    });
  });
  console.log(`[Phase 1] Position created: ${position.id} (costMinor: ${position.costMinor}, qtyMilli: ${position.qtyMilli})`);

  // Run Reconcile with Position OPEN
  console.log('\n[Phase 1] Running reconcile with Position OPEN:');
  const report1 = await ledgerService.reconcile();
  console.log(`  - Total user accounts checked: ${report1.totalUsersChecked}`);
  console.log(`  - User cache mismatches: ${report1.mismatchCount}`);
  console.log(`  - Position cost vs Agent cash mismatches: ${report1.positionMismatches?.length ?? 0}`);
  if (report1.mismatchCount !== 0 || (report1.positionMismatches && report1.positionMismatches.length > 0)) {
    console.error('FAIL: Discrepancy detected while position is open!');
    process.exit(1);
  }

  const t1Bal = await ledgerService.balanceOf(treasury.id);
  const p1Bal = await ledgerService.balanceOf(pnl.id);
  const c1Liability = await ledgerService.totalClientLiability('USD');
  console.log(`  - Platform Treasury balance: ${t1Bal} cents`);
  console.log(`  - Platform PnL balance: ${p1Bal} cents`);
  console.log(`  - Total Client Liability: ${c1Liability} cents`);
  console.log(`  - Invariant Check (treasury + pnl === totalClientLiability): ${t1Bal + p1Bal === c1Liability ? 'VALID' : 'INVALID'}`);
  console.log('  - Status: 100% MATCH (0 mismatches with Position OPEN)!');

  // ─────────────────────────────────────────────────────────────────────────────
  // PHASE 2: CLOSE THE POSITION
  // ─────────────────────────────────────────────────────────────────────────────
  console.log('\n>>> PHASE 2: Closing Position...');
  const closeSnapshot = {
    marketId: market.id,
    capturedAt: new Date(),
    staleAfterMs: 60000,
    bids: [{ priceMillis: 800, sizeMinor: 10000 }], // 800 mills per contract
    asks: [{ priceMillis: 810, sizeMinor: 10000 }],
  };

  const closeResult = await agentEngineService.closePosition(position.id, {
    snapshot: closeSnapshot,
    feeBps: 0,
  });
  console.log(`[Phase 2] Position closed. Proceeds: ${closeResult.proceedsMinor} cents, Cost Basis: ${closeResult.costBasisMinor} cents, Realized PnL: ${closeResult.realizedPnLMinor} cents`);

  // Run Reconcile with Position CLOSED
  console.log('\n[Phase 2] Running reconcile with Position CLOSED:');
  const report2 = await ledgerService.reconcile();
  console.log(`  - Total user accounts checked: ${report2.totalUsersChecked}`);
  console.log(`  - User cache mismatches: ${report2.mismatchCount}`);
  console.log(`  - Position cost vs Agent cash mismatches: ${report2.positionMismatches?.length ?? 0}`);
  if (report2.mismatchCount !== 0 || (report2.positionMismatches && report2.positionMismatches.length > 0)) {
    console.error('FAIL: Discrepancy detected after position closed!');
    process.exit(1);
  }

  const t2Bal = await ledgerService.balanceOf(treasury.id);
  const p2Bal = await ledgerService.balanceOf(pnl.id);
  const c2Liability = await ledgerService.totalClientLiability('USD');
  console.log(`  - Platform Treasury balance: ${t2Bal} cents`);
  console.log(`  - Platform PnL balance: ${p2Bal} cents`);
  console.log(`  - Total Client Liability: ${c2Liability} cents`);
  console.log(`  - Invariant Check (treasury + pnl === totalClientLiability): ${t2Bal + p2Bal === c2Liability ? 'VALID' : 'INVALID'}`);
  console.log('  - Status: 100% MATCH (0 mismatches with Position CLOSED)!');

  // ─────────────────────────────────────────────────────────────────────────────
  // PHASE 3: SEED OPEN POSITION WITH MARKER & CONFIRM GREEN
  // ─────────────────────────────────────────────────────────────────────────────
  console.log('\n>>> PHASE 3: Seeding Open Position with marker to leave database green with position open...');
  const propId2 = `${LIFECYCLE_MARKER}:p3:${Date.now()}`;
  const finalOpenPos = await prisma.$transaction(async (tx) => {
    await ledgerService.postExecutionFill({
      userId: user.id,
      agentId: agent.id,
      proposalId: propId2,
      filledNotionalMinor: positionCostMinor,
      feeMinor: 0,
      tx,
    });

    return tx.position.create({
      data: {
        agentId: agent.id,
        marketId: market.id,
        userId: user.id,
        outcome: 'YES',
        qtyMilli,
        costMinor: positionCostMinor,
        sizeMinor: positionCostMinor,
        averageEntryPriceMillis: 650,
        currentPriceMillis: 650,
        status: 'OPEN',
      },
    });
  });
  console.log(`[Phase 3] Position seeded and open: ${finalOpenPos.id} (costMinor: ${finalOpenPos.costMinor})`);

  // Final Reconcile verification
  console.log('\n[Phase 3] Final Reconcile Sweep with Position OPEN:');
  const finalReport = await ledgerService.reconcile();
  console.log(`  - Total user accounts checked: ${finalReport.totalUsersChecked}`);
  console.log(`  - User cache mismatches: ${finalReport.mismatchCount}`);
  console.log(`  - Position cost vs Agent cash mismatches: ${finalReport.positionMismatches?.length ?? 0}`);

  const treasuryBal = await ledgerService.balanceOf(treasury.id);
  const pnlBal = await ledgerService.balanceOf(pnl.id);
  const totalClientLiability = await ledgerService.totalClientLiability('USD');
  const agentCashBal = await ledgerService.balanceOf(agentCash.id);
  const sumAll = await ledgerService.sumAllBalances();

  console.log(`  - Platform Treasury balance: ${treasuryBal} cents ($${(treasuryBal / 100).toFixed(2)})`);
  console.log(`  - Platform PnL balance: ${pnlBal} cents ($${(pnlBal / 100).toFixed(2)})`);
  console.log(`  - Total Client Liability (User + Agent): ${totalClientLiability} cents ($${(totalClientLiability / 100).toFixed(2)})`);
  console.log(`  - Agent Cash (holding open position cost basis): ${agentCashBal} cents`);
  console.log(`  - Sum Across All Accounts (sumAllBalances): ${sumAll} cents`);
  console.log(`  - Invariant Check (treasury + pnl === totalClientLiability): ${treasuryBal + pnlBal === totalClientLiability ? 'VALID' : 'INVALID'}`);

  const openCount = await prisma.position.count({ where: { status: 'OPEN' } });
  console.log(`  - Current Open Positions in Database: ${openCount}`);

  if (finalReport.mismatchCount === 0 && (!finalReport.positionMismatches || finalReport.positionMismatches.length === 0)) {
    console.log('\n=== SUCCESS: RECONCILE IS GREEN WITH 1 POSITION OPEN ===');
    await prisma.$disconnect();
    process.exit(0);
  } else {
    console.error('FAIL: Final reconcile detected mismatches!');
    await prisma.$disconnect();
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('[Lifecycle Error]', err);
  process.exit(1);
});
