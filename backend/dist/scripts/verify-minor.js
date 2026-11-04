"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runVerify = runVerify;
const client_1 = require("@prisma/client");
const money_1 = require("../src/common/money");
const prisma = new client_1.PrismaClient();
async function runVerify() {
    console.log('--- Starting Minor Units Verification Sweep ---');
    const mismatches = [];
    let totalChecked = 0;
    function check(model, id, field, floatVal, minorVal) {
        totalChecked++;
        if (floatVal === null || floatVal === undefined) {
            if (minorVal !== null && minorVal !== undefined && minorVal !== 0) {
                mismatches.push({
                    model,
                    id,
                    field,
                    floatValue: floatVal,
                    minorValue: minorVal,
                    delta: Math.abs((0, money_1.fromMinor)(minorVal)),
                });
            }
            return;
        }
        if (minorVal === null || minorVal === undefined) {
            mismatches.push({
                model,
                id,
                field,
                floatValue: floatVal,
                minorValue: minorVal,
                delta: Math.abs(floatVal),
            });
            return;
        }
        const converted = (0, money_1.fromMinor)(minorVal);
        const delta = Math.abs(converted - floatVal);
        if (delta > 0.0101) {
            mismatches.push({
                model,
                id,
                field,
                floatValue: floatVal,
                minorValue: minorVal,
                delta,
            });
        }
    }
    const users = await prisma.user.findMany();
    for (const u of users) {
        check('User', u.id, 'testBalance', u.testBalance, u.testBalanceMinor);
        check('User', u.id, 'liveBalance', u.liveBalance, u.liveBalanceMinor);
        check('User', u.id, 'creatorEarnings', u.creatorEarnings, u.creatorEarningsMinor);
    }
    const wallets = await prisma.wallet.findMany();
    for (const w of wallets) {
        check('Wallet', w.id, 'balance', w.balance, w.balanceMinor);
    }
    const agents = await prisma.agent.findMany();
    for (const a of agents) {
        check('Agent', a.id, 'totalProfit', a.totalProfit, a.totalProfitMinor);
    }
    const riskConfigs = await prisma.agentRiskConfig.findMany();
    for (const r of riskConfigs) {
        check('AgentRiskConfig', r.id, 'maxPositionSize', r.maxPositionSize, r.maxPositionSizeMinor);
        check('AgentRiskConfig', r.id, 'maxDailyLoss', r.maxDailyLoss, r.maxDailyLossMinor);
    }
    const markets = await prisma.market.findMany();
    for (const m of markets) {
        check('Market', m.id, 'yesPrice', m.yesPrice, m.yesPriceMinor);
        check('Market', m.id, 'noPrice', m.noPrice, m.noPriceMinor);
    }
    const snapshots = await prisma.marketSnapshot.findMany();
    for (const s of snapshots) {
        check('MarketSnapshot', s.id, 'yesPrice', s.yesPrice, s.yesPriceMinor);
        check('MarketSnapshot', s.id, 'noPrice', s.noPrice, s.noPriceMinor);
    }
    const proposals = await prisma.tradeProposal.findMany();
    for (const p of proposals) {
        check('TradeProposal', p.id, 'suggestedSize', p.suggestedSize, p.suggestedSizeMinor);
    }
    const trades = await prisma.trade.findMany();
    for (const t of trades) {
        check('Trade', t.id, 'size', t.size, t.sizeMinor);
        check('Trade', t.id, 'price', t.price, t.priceMinor);
        check('Trade', t.id, 'pnl', t.pnl, t.pnlMinor);
    }
    const positions = await prisma.position.findMany();
    for (const pos of positions) {
        check('Position', pos.id, 'size', pos.size, pos.sizeMinor);
        check('Position', pos.id, 'averageEntryPrice', pos.averageEntryPrice, pos.averageEntryPriceMinor);
        check('Position', pos.id, 'currentPrice', pos.currentPrice, pos.currentPriceMinor);
        check('Position', pos.id, 'unrealizedPnL', pos.unrealizedPnL, pos.unrealizedPnLMinor);
        check('Position', pos.id, 'realizedPnL', pos.realizedPnL, pos.realizedPnLMinor);
    }
    console.log(`[Verify] Total fields checked: ${totalChecked}`);
    console.log(`[Verify] Total mismatches found: ${mismatches.length}`);
    if (mismatches.length > 0) {
        console.error('[Verify] Mismatches detected:');
        console.error(JSON.stringify(mismatches, null, 2));
    }
    else {
        console.log('[Verify] 100% integrity verified! All minor units match old floats within 1 cent.');
    }
    return {
        totalChecked,
        mismatchCount: mismatches.length,
        mismatches,
    };
}
if (require.main === module) {
    runVerify()
        .then((report) => {
        if (report.mismatchCount > 0) {
            process.exit(1);
        }
        process.exit(0);
    })
        .catch((err) => {
        console.error('[Verify Error]', err);
        process.exit(1);
    });
}
//# sourceMappingURL=verify-minor.js.map