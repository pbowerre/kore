"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runBackfill = runBackfill;
const client_1 = require("@prisma/client");
const money_1 = require("../src/common/money");
const prisma = new client_1.PrismaClient();
async function backfillBatch(modelName, fetchFn, updateFn, batchSize = 500) {
    let skip = 0;
    let totalProcessed = 0;
    while (true) {
        const items = await fetchFn(skip, batchSize);
        if (items.length === 0)
            break;
        for (const item of items) {
            await updateFn(item);
            totalProcessed++;
        }
        skip += items.length;
        console.log(`[Backfill] ${modelName}: processed ${totalProcessed} records...`);
    }
    return totalProcessed;
}
async function runBackfill(force = false) {
    console.log('--- Starting Money Minor Units Backfill (migration:minor:v1) ---');
    const existingMarker = await prisma.migrationRecord.findUnique({
        where: { key: 'migration:minor:v1' },
    });
    if (existingMarker && !force) {
        console.log(`[Guard] Migration "migration:minor:v1" was already applied at ${existingMarker.appliedAt.toISOString()}. ` +
            `Aborting execution to prevent duplicate processing. Pass --force to override.`);
        return existingMarker.details || {};
    }
    const counts = {};
    counts.users = await backfillBatch('User', (skip, take) => prisma.user.findMany({ skip, take }), (u) => prisma.user.update({
        where: { id: u.id },
        data: {
            testBalanceMinor: (0, money_1.toMinor)(u.testBalance),
            liveBalanceMinor: (0, money_1.toMinor)(u.liveBalance),
            creatorEarningsMinor: (0, money_1.toMinor)(u.creatorEarnings),
        },
    }));
    counts.wallets = await backfillBatch('Wallet', (skip, take) => prisma.wallet.findMany({ skip, take }), (w) => prisma.wallet.update({
        where: { id: w.id },
        data: {
            balanceMinor: (0, money_1.toMinor)(w.balance),
        },
    }));
    counts.agents = await backfillBatch('Agent', (skip, take) => prisma.agent.findMany({ skip, take }), (a) => prisma.agent.update({
        where: { id: a.id },
        data: {
            totalProfitMinor: (0, money_1.toMinor)(a.totalProfit),
        },
    }));
    counts.riskConfigs = await backfillBatch('AgentRiskConfig', (skip, take) => prisma.agentRiskConfig.findMany({ skip, take }), (r) => prisma.agentRiskConfig.update({
        where: { id: r.id },
        data: {
            maxPositionSizeMinor: (0, money_1.toMinor)(r.maxPositionSize),
            maxDailyLossMinor: (0, money_1.toMinor)(r.maxDailyLoss),
        },
    }));
    counts.markets = await backfillBatch('Market', (skip, take) => prisma.market.findMany({ skip, take }), (m) => prisma.market.update({
        where: { id: m.id },
        data: {
            yesPriceMinor: (0, money_1.toMinor)(m.yesPrice),
            noPriceMinor: (0, money_1.toMinor)(m.noPrice),
            volumeUsd: Math.round(m.volume),
            liquidityUsd: Math.round(m.liquidity),
        },
    }));
    counts.marketSnapshots = await backfillBatch('MarketSnapshot', (skip, take) => prisma.marketSnapshot.findMany({ skip, take }), (s) => prisma.marketSnapshot.update({
        where: { id: s.id },
        data: {
            yesPriceMinor: (0, money_1.toMinor)(s.yesPrice),
            noPriceMinor: (0, money_1.toMinor)(s.noPrice),
            volumeUsd: Math.round(s.volume),
            liquidityUsd: Math.round(s.liquidity),
        },
    }));
    counts.tradeProposals = await backfillBatch('TradeProposal', (skip, take) => prisma.tradeProposal.findMany({ skip, take }), (p) => prisma.tradeProposal.update({
        where: { id: p.id },
        data: {
            suggestedSizeMinor: (0, money_1.toMinor)(p.suggestedSize),
        },
    }));
    counts.trades = await backfillBatch('Trade', (skip, take) => prisma.trade.findMany({ skip, take }), (t) => prisma.trade.update({
        where: { id: t.id },
        data: {
            sizeMinor: (0, money_1.toMinor)(t.size),
            priceMinor: (0, money_1.toMinor)(t.price),
            pnlMinor: t.pnl !== null && t.pnl !== undefined ? (0, money_1.toMinor)(t.pnl) : 0,
        },
    }));
    counts.positions = await backfillBatch('Position', (skip, take) => prisma.position.findMany({ skip, take }), (pos) => prisma.position.update({
        where: { id: pos.id },
        data: {
            sizeMinor: (0, money_1.toMinor)(pos.size),
            averageEntryPriceMinor: (0, money_1.toMinor)(pos.averageEntryPrice),
            currentPriceMinor: (0, money_1.toMinor)(pos.currentPrice),
            unrealizedPnLMinor: (0, money_1.toMinor)(pos.unrealizedPnL),
            realizedPnLMinor: (0, money_1.toMinor)(pos.realizedPnL),
        },
    }));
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
//# sourceMappingURL=backfill-minor.js.map