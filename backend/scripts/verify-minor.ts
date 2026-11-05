import { PrismaClient } from '@prisma/client';
import { fromMinor } from '../src/common/money';

const prisma = new PrismaClient();

export interface VerificationMismatch {
  model: string;
  id: string;
  field: string;
  floatValue: number | null | undefined;
  minorValue: number | null | undefined;
  delta: number;
}

export interface VerificationReport {
  totalChecked: number;
  mismatchCount: number;
  mismatches: VerificationMismatch[];
}

export async function runVerify(): Promise<VerificationReport> {
  console.log('--- Starting Minor Units Verification Sweep ---');

  const mismatches: VerificationMismatch[] = [];
  let totalChecked = 0;

  function check(
    model: string,
    id: string,
    field: string,
    floatVal: number | null | undefined,
    minorVal: number | null | undefined,
  ) {
    totalChecked++;

    if (floatVal === null || floatVal === undefined) {
      if (minorVal !== null && minorVal !== undefined && minorVal !== 0) {
        mismatches.push({
          model,
          id,
          field,
          floatValue: floatVal,
          minorValue: minorVal,
          delta: Math.abs(fromMinor(minorVal)),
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

    const converted = fromMinor(minorVal);
    const delta = Math.abs(converted - floatVal);

    // Assert converted minor is within 1 cent (0.0101) of the old float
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

  // 1. Users
  const users = await prisma.user.findMany();
  for (const u of users) {
    check('User', u.id, 'testBalance', u.testBalance, u.testBalanceMinor);
    check('User', u.id, 'liveBalance', u.liveBalance, u.liveBalanceMinor);
    check('User', u.id, 'creatorEarnings', u.creatorEarnings, u.creatorEarningsMinor);
  }

  // 2. Wallets
  const wallets = await prisma.wallet.findMany();
  for (const w of wallets) {
    check('Wallet', w.id, 'balance', w.balance, w.balanceMinor);
  }

  // 3. Agents
  const agents = await prisma.agent.findMany();
  for (const a of agents) {
    check('Agent', a.id, 'totalProfit', a.totalProfit, a.totalProfitMinor);
  }

  // 4. AgentRiskConfig
  const riskConfigs = await prisma.agentRiskConfig.findMany();
  for (const r of riskConfigs) {
    check('AgentRiskConfig', r.id, 'maxPositionSize', r.maxPositionSize, r.maxPositionSizeMinor);
    check('AgentRiskConfig', r.id, 'maxDailyLoss', r.maxDailyLoss, r.maxDailyLossMinor);
  }

  // 5. Markets
  const markets = await prisma.market.findMany();
  for (const m of markets) {
    check('Market', m.id, 'yesPrice', m.yesPrice, m.yesPriceMillis / 10);
    check('Market', m.id, 'noPrice', m.noPrice, m.noPriceMillis / 10);
  }

  // 6. MarketSnapshots
  const snapshots = await prisma.marketSnapshot.findMany();
  for (const s of snapshots) {
    check('MarketSnapshot', s.id, 'yesPrice', s.yesPrice, s.yesPriceMillis / 10);
    check('MarketSnapshot', s.id, 'noPrice', s.noPrice, s.noPriceMillis / 10);
  }

  // 7. TradeProposals
  const proposals = await prisma.tradeProposal.findMany();
  for (const p of proposals) {
    check('TradeProposal', p.id, 'suggestedSize', p.suggestedSize, p.suggestedSizeMinor);
  }

  // 8. Trades
  const trades = await prisma.trade.findMany();
  for (const t of trades) {
    check('Trade', t.id, 'size', t.size, t.sizeMinor);
    check('Trade', t.id, 'price', t.price, t.priceMillis / 10);
    check('Trade', t.id, 'pnl', t.pnl, t.pnlMinor);
  }

  // 9. Positions
  const positions = await prisma.position.findMany();
  for (const pos of positions) {
    check('Position', pos.id, 'size', pos.size, pos.sizeMinor);
    check('Position', pos.id, 'averageEntryPrice', pos.averageEntryPrice, pos.averageEntryPriceMillis / 10);
    check('Position', pos.id, 'currentPrice', pos.currentPrice, pos.currentPriceMillis / 10);
    check('Position', pos.id, 'unrealizedPnL', pos.unrealizedPnL, pos.unrealizedPnLMinor);
    check('Position', pos.id, 'realizedPnL', pos.realizedPnL, pos.realizedPnLMinor);
  }

  console.log(`[Verify] Total fields checked: ${totalChecked}`);
  console.log(`[Verify] Total mismatches found: ${mismatches.length}`);

  if (mismatches.length > 0) {
    console.error('[Verify] Mismatches detected:');
    console.error(JSON.stringify(mismatches, null, 2));
  } else {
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
