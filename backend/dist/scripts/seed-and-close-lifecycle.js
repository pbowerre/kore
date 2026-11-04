"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const prisma_service_1 = require("../src/prisma/prisma.service");
const ledger_service_1 = require("../src/ledger/ledger.service");
const agent_engine_service_1 = require("../src/agent-engine/agent-engine.service");
const risk_service_1 = require("../src/risk/risk.service");
const agents_service_1 = require("../src/agents/agents.service");
const markets_service_1 = require("../src/markets/markets.service");
const quant_service_1 = require("../src/trading/quant.service");
async function main() {
    console.log('=== Step 1.6a Position Lifecycle & Reconcile Verification ===');
    const prisma = new prisma_service_1.PrismaService();
    await prisma.$connect();
    const ledgerService = new ledger_service_1.LedgerService(prisma);
    await ledgerService.onModuleInit();
    const riskService = new risk_service_1.RiskService(prisma);
    const agentsService = new agents_service_1.AgentsService(prisma);
    const marketsService = new markets_service_1.MarketsService(prisma);
    const quantService = new quant_service_1.QuantService();
    const agentEngineService = new agent_engine_service_1.AgentEngineService(prisma, riskService, agentsService, marketsService, quantService, ledgerService);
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
    const userCash = await ledgerService.getOrCreateUserCashAccount(user.id);
    const userBal = await ledgerService.balanceOf(userCash.id);
    if (userBal < 50000) {
        const { treasury } = await ledgerService.ensurePlatformAccounts();
        await ledgerService.postTransfer(treasury.id, userCash.id, 100000);
        await prisma.user.update({
            where: { id: user.id },
            data: { testBalanceMinor: await ledgerService.balanceOf(userCash.id) },
        });
    }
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
    let market = await prisma.market.findFirst({ where: { title: 'Lifecycle BTC Test Market' } });
    if (!market) {
        market = await prisma.market.create({
            data: {
                title: 'Lifecycle BTC Test Market',
                category: 'Crypto',
                status: 'ACTIVE',
                yesPrice: 0.65,
                yesPriceMinor: 65,
                noPrice: 0.35,
                noPriceMinor: 35,
                volume: 1000000.0,
                volumeUsd: 1000000,
                liquidity: 500000.0,
                liquidityUsd: 500000,
                source: 'Polymarket',
            },
        });
    }
    await prisma.position.deleteMany({
        where: { agentId: agent.id, marketId: market.id },
    });
    const agentCash = await ledgerService.getOrCreateAgentCashAccount(agent.id);
    const currentAgentBal = await ledgerService.balanceOf(agentCash.id);
    if (currentAgentBal !== 0) {
        const { treasury } = await ledgerService.ensurePlatformAccounts();
        if (currentAgentBal > 0) {
            await ledgerService.postTransfer(agentCash.id, treasury.id, currentAgentBal);
        }
        else {
            await ledgerService.postTransfer(treasury.id, agentCash.id, Math.abs(currentAgentBal));
        }
    }
    console.log('\n>>> PHASE 1: Seeding 1 Open Position...');
    const positionCostMinor = 6500;
    const qtyMilli = 100000;
    const proposalId = `lifecycle-prop-${Date.now()}`;
    await ledgerService.postExecutionFill({
        userId: user.id,
        agentId: agent.id,
        proposalId,
        filledNotionalMinor: positionCostMinor,
        feeMinor: 0,
    });
    const position = await prisma.position.create({
        data: {
            agentId: agent.id,
            marketId: market.id,
            userId: user.id,
            outcome: 'YES',
            qtyMilli,
            costMinor: positionCostMinor,
            sizeMinor: positionCostMinor,
            averageEntryPriceMinor: 65,
            currentPriceMinor: 65,
            status: 'OPEN',
        },
    });
    console.log(`[Phase 1] Position created: ${position.id} (costMinor: ${position.costMinor}, qtyMilli: ${position.qtyMilli})`);
    console.log('\n[Phase 1] Running reconcile with Position OPEN:');
    const report1 = await ledgerService.reconcile();
    console.log(`  - Total user accounts checked: ${report1.totalUsersChecked}`);
    console.log(`  - User cache mismatches: ${report1.mismatchCount}`);
    console.log(`  - Position cost vs Agent cash mismatches: ${report1.positionMismatches?.length ?? 0}`);
    if (report1.mismatchCount !== 0 || (report1.positionMismatches && report1.positionMismatches.length > 0)) {
        console.error('FAIL: Discrepancy detected while position is open!');
        process.exit(1);
    }
    console.log('  - Status: 100% MATCH (0 mismatches with Position OPEN)!');
    console.log('\n>>> PHASE 2: Closing Position...');
    const closeSnapshot = {
        marketId: market.id,
        capturedAt: new Date(),
        staleAfterMs: 60000,
        bids: [{ priceMinor: 80, sizeMinor: 10000 }],
        asks: [{ priceMinor: 81, sizeMinor: 10000 }],
    };
    const closeResult = await agentEngineService.closePosition(position.id, {
        snapshot: closeSnapshot,
        feeBps: 0,
    });
    console.log(`[Phase 2] Position closed. Proceeds: ${closeResult.proceedsMinor} cents, Cost Basis: ${closeResult.costBasisMinor} cents, Realized PnL: ${closeResult.realizedPnLMinor} cents`);
    console.log('\n[Phase 2] Running reconcile with Position CLOSED:');
    const report2 = await ledgerService.reconcile();
    console.log(`  - Total user accounts checked: ${report2.totalUsersChecked}`);
    console.log(`  - User cache mismatches: ${report2.mismatchCount}`);
    console.log(`  - Position cost vs Agent cash mismatches: ${report2.positionMismatches?.length ?? 0}`);
    if (report2.mismatchCount !== 0 || (report2.positionMismatches && report2.positionMismatches.length > 0)) {
        console.error('FAIL: Discrepancy detected after position closed!');
        process.exit(1);
    }
    console.log('  - Status: 100% MATCH (0 mismatches with Position CLOSED)!');
    console.log('\n>>> PHASE 3: Re-seeding 1 Open Position to leave database green with position open...');
    const propId2 = `lifecycle-prop-open-${Date.now()}`;
    await ledgerService.postExecutionFill({
        userId: user.id,
        agentId: agent.id,
        proposalId: propId2,
        filledNotionalMinor: positionCostMinor,
        feeMinor: 0,
    });
    const finalOpenPos = await prisma.position.create({
        data: {
            agentId: agent.id,
            marketId: market.id,
            userId: user.id,
            outcome: 'YES',
            qtyMilli,
            costMinor: positionCostMinor,
            sizeMinor: positionCostMinor,
            averageEntryPriceMinor: 65,
            currentPriceMinor: 65,
            status: 'OPEN',
        },
    });
    console.log(`[Phase 3] Position seeded and open: ${finalOpenPos.id} (costMinor: ${finalOpenPos.costMinor})`);
    console.log('\n[Phase 3] Final Reconcile Sweep with Position OPEN:');
    const finalReport = await ledgerService.reconcile();
    console.log(`  - Total user accounts checked: ${finalReport.totalUsersChecked}`);
    console.log(`  - User cache mismatches: ${finalReport.mismatchCount}`);
    console.log(`  - Position cost vs Agent cash mismatches: ${finalReport.positionMismatches?.length ?? 0}`);
    const { treasury, fee, pnl } = await ledgerService.ensurePlatformAccounts('USD');
    const treasuryBal = await ledgerService.balanceOf(treasury.id);
    const pnlBal = await ledgerService.balanceOf(pnl.id);
    const totalUserLiability = await ledgerService.totalUserLiability('USD');
    const sumAll = await ledgerService.sumAllBalances();
    console.log(`  - Platform Treasury balance: ${treasuryBal} cents`);
    console.log(`  - Platform PnL balance: ${pnlBal} cents`);
    console.log(`  - Total User Liability: ${totalUserLiability} cents`);
    console.log(`  - Sum Across All Accounts (sumAllBalances): ${sumAll} cents`);
    console.log(`  - Invariant Check (treasury + pnl === totalUserLiability): ${treasuryBal + pnlBal === totalUserLiability ? 'VALID' : 'INVALID'}`);
    const openCount = await prisma.position.count({ where: { status: 'OPEN' } });
    console.log(`  - Current Open Positions in Database: ${openCount}`);
    if (finalReport.mismatchCount === 0 && (!finalReport.positionMismatches || finalReport.positionMismatches.length === 0)) {
        console.log('\n=== SUCCESS: RECONCILE IS GREEN WITH 1 POSITION OPEN ===');
        process.exit(0);
    }
    else {
        console.error('FAIL: Final reconcile detected mismatches!');
        process.exit(1);
    }
}
main().catch((err) => {
    console.error('[Lifecycle Error]', err);
    process.exit(1);
});
//# sourceMappingURL=seed-and-close-lifecycle.js.map