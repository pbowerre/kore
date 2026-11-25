import { PrismaClient } from '@prisma/client';
import { Test } from '@nestjs/testing';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from '../src/app.module';
import { AuthService } from '../src/auth/auth.service';
import { LedgerService } from '../src/ledger/ledger.service';
import { AgentEngineService } from '../src/agent-engine/agent-engine.service';
import { signAccessToken } from '../src/auth/jwt.util';
import { bootstrapSystem, getDatabaseUrl } from './bootstrap';
import { checkLedgerInvariants } from './assert-ledger-invariants';
import * as request from 'supertest';
import * as fs from 'fs';
import * as path from 'path';

process.env.USE_MOCK_CHAIN = 'true';

// Pre-load all environment variables from backend/.env
const envPath = path.resolve(__dirname, '../.env');
if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, 'utf8');
  for (const line of envContent.split('\n')) {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith('#') && trimmed.includes('=')) {
      const idx = trimmed.indexOf('=');
      const key = trimmed.slice(0, idx).trim();
      let val = trimmed.slice(idx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  }
}

(BigInt.prototype as any).toJSON = function () {
  return this.toString();
};

const dbUrl = getDatabaseUrl();
if (!dbUrl) {
  console.error('[cold-start-rehearsal] ERROR: No DATABASE_URL found in backend/.env');
  process.exit(1);
}
process.env.DATABASE_URL = dbUrl;

async function runColdStartRehearsal() {
  console.log('====================================================');
  console.log('   COLD-START REHEARSAL: FRESH GENESIS & MONEY PATHS');
  console.log('====================================================\n');

  const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
  await prisma.$connect();

  try {
    // 1.1 Wipe dev database completely (in foreign-key dependency order)
    console.log('[1.1] Wiping all dev database collections...');
    await prisma.reasoningEvent.deleteMany({});
    await prisma.tradeProposal.deleteMany({});
    await prisma.trade.deleteMany({});
    await prisma.position.deleteMany({});
    await prisma.bookLevel.deleteMany({});
    await prisma.bookSnapshot.deleteMany({});
    await prisma.marketSnapshot.deleteMany({});
    await prisma.market.deleteMany({});
    await prisma.agentRiskConfig.deleteMany({});
    await prisma.agentStrategy.deleteMany({});
    await prisma.agent.deleteMany({});
    await prisma.ledgerEntry.deleteMany({});
    await prisma.ledgerTransaction.deleteMany({});
    await prisma.ledgerAccount.deleteMany({});
    await prisma.withdrawal.deleteMany({});
    await prisma.deposit.deleteMany({});
    await prisma.waitlistEntry.deleteMany({});
    await prisma.migrationRecord.deleteMany({});
    await prisma.refreshToken.deleteMany({});
    await prisma.payment.deleteMany({});
    await prisma.subscription.deleteMany({});
    await prisma.creditBalance.deleteMany({});
    await prisma.chainCursor.deleteMany({});
    await prisma.wallet.deleteMany({});
    await prisma.walletCounter.deleteMany({});
    await prisma.user.deleteMany({});
    console.log('[1.1] Wiped cleanly. Dev database collections are empty.\n');

    // 1.2 Run migrations / bootstrap
    console.log('[1.2] Running idempotent system accounts bootstrap...');
    const systemAccounts = await bootstrapSystem(prisma);
    console.log('[1.2] System accounts asserted and verified post-bootstrap.\n');

    // 1.3 Register a brand-new user through the real registration endpoint
    console.log('[1.3] Initializing NestJS application for real HTTP registration...');
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    const app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
    await app.init();

    const testPassword = 'StrongLaunchPassword2026!';
    const testEmail = `launch-user-${Date.now()}@koremarkets.com`;
    const testName = 'Launch Genesis User';

    console.log(`[1.3] Submitting POST /auth/register for ${testEmail}...`);
    const regRes = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        name: testName,
        email: testEmail,
        password: testPassword,
        plan: 'FREE',
      });

    if (regRes.status !== 201 || !regRes.body?.success) {
      throw new Error(`Real registration failed (status ${regRes.status}): ${JSON.stringify(regRes.body)}`);
    }

    const createdUser = regRes.body.user;
    console.log(`[1.3] Real registration succeeded! User ID: ${createdUser.id}, mode: ${createdUser.mode}`);

    // Update user mode to LIVE so deposit/withdrawal exercise live money path
    await prisma.user.update({
      where: { id: createdUser.id },
      data: { mode: 'LIVE' },
    });

    const authService = app.get(AuthService);
    const ledgerService = app.get(LedgerService);
    const agentEngineService = app.get(AgentEngineService);

    const jwtToken = signAccessToken({
      sub: createdUser.id,
      role: 'USER',
    });

    // 1.3 (b) Perform one deposit end to end via real HTTP POST /users/:id/deposit ($50.00 = 5000 cents)
    console.log('[1.3] Performing real deposit end to end via HTTP ($50.00)...');
    const depositTxHash = `0x${'a1'.repeat(32)}`;
    const depositIdempKey = `http-dep-${Date.now()}`;

    const depRes = await request(app.getHttpServer())
      .post(`/users/${createdUser.id}/deposit`)
      .set('Authorization', `Bearer ${jwtToken}`)
      .set('Idempotency-Key', depositIdempKey)
      .send({
        amount: 50,
        mode: 'LIVE',
        txHash: depositTxHash,
      });

    if (depRes.status !== 201 && depRes.status !== 200) {
      throw new Error(`Real HTTP deposit failed (status ${depRes.status}): ${JSON.stringify(depRes.body)}`);
    }

    const userCashAcc = await ledgerService.getOrCreateUserCashAccount(createdUser.id, 'USD');
    const postDepositBalance = await ledgerService.balanceOf(userCashAcc.id);
    console.log(`[1.3] HTTP Deposit confirmed! User ledger balance: ${postDepositBalance} cents ($${(postDepositBalance / 100).toFixed(2)})`);

    // 2.1 TRADING PATH: Place and fill one trade after deposit on cold data
    console.log('[2.1] Placing and filling trade on cold data...');
    const market = await prisma.market.create({
      data: {
        title: 'Will Polygon 2.0 launch on mainnet by end of quarter?',
        category: 'Crypto',
        status: 'ACTIVE',
        yesPrice: 0.50,
        yesPriceMillis: 500,
        noPrice: 0.50,
        noPriceMillis: 500,
        volume: 100000,
        volumeUsd: 1000,
        liquidity: 50000,
        liquidityUsd: 500,
        source: 'Polymarket',
      },
    });

    const agent = await prisma.agent.create({
      data: {
        name: 'Cold-Start Genesis Trading Agent',
        slug: `genesis-agent-${Date.now()}`,
        description: 'Trading agent for cold start rehearsal',
        ownerId: createdUser.id,
        role: 'TRADING',
        specialty: 'ARBITRAGE',
        status: 'ACTIVE',
        executionMode: 'PAPER',
      },
    });

    const fillId = `genesis-fill-${Date.now()}`;
    const fillResult = await agentEngineService.applyFill({
      fillId,
      agentId: agent.id,
      marketId: market.id,
      userId: createdUser.id,
      action: 'BUY_YES',
      sizeMinor: 1000, // $10.00
      filledNotionalMinor: 1000, // $10.00
      filledQtyMilli: 20000, // 20 units @ 500 mills
      priceMillis: 500,
      feeMinor: 0,
    });
    console.log(`[2.1] Trade placed and filled! Trade ID: ${fillResult.trade.id}, Position ID: ${fillResult.position.id}`);

    // 1.3 (c) Perform one withdrawal end to end via real HTTP POST /users/:id/withdraw ($20.00 gross, $0.40 fee, $19.60 net)
    console.log('[1.3] Performing real withdrawal end to end via HTTP ($20.00 gross)...');
    const destAddr = '0x89205A3a3b2a66663F1200021b0C8E3db1a07B81';
    const withdrawIdempKey = `http-withdraw-${Date.now()}`;

    const withdrawRes = await request(app.getHttpServer())
      .post(`/users/${createdUser.id}/withdraw`)
      .set('Authorization', `Bearer ${jwtToken}`)
      .set('Idempotency-Key', withdrawIdempKey)
      .send({
        amount: 20,
        destinationAddress: destAddr,
        password: testPassword,
        mode: 'LIVE',
      });

    if (withdrawRes.status !== 201 && withdrawRes.status !== 200) {
      throw new Error(`Real HTTP withdrawal failed (status ${withdrawRes.status}): ${JSON.stringify(withdrawRes.body)}`);
    }

    if (withdrawRes.body.feeMinor !== 40 || withdrawRes.body.netMinor !== 1960) {
      throw new Error(
        `Withdrawal fee calculation mismatch: feeMinor=${withdrawRes.body.feeMinor} (expected 40), netMinor=${withdrawRes.body.netMinor} (expected 1960)`,
      );
    }

    const withdrawalId = withdrawRes.body.withdrawal.id;
    console.log(`[1.3] HTTP Withdrawal created! ID: ${withdrawalId}, feeMinor: ${withdrawRes.body.feeMinor}, netMinor: ${withdrawRes.body.netMinor}`);

    // Settle withdrawal
    const settleTxHash = `0x${'b2'.repeat(32)}`;
    await prisma.withdrawal.update({
      where: { id: withdrawalId },
      data: { txHash: settleTxHash },
    });
    await ledgerService.settleWithdrawal(withdrawalId);
    console.log(`[1.3] Withdrawal settled! txHash: ${settleTxHash}`);

    // Assert FEE account is non-zero after settle
    const { fee: feeAcc } = await ledgerService.ensurePlatformAccounts('USD');
    const feeBal = await ledgerService.balanceOf(feeAcc.id);
    if (feeBal <= 0) {
      throw new Error(`Expected non-zero FEE account balance post-settle, got ${feeBal}`);
    }
    console.log(`[1.3] FEE account non-zero post-settle verified: ${feeBal} cents ($${(feeBal / 100).toFixed(2)})`);

    const finalBalance = await ledgerService.balanceOf(userCashAcc.id);
    console.log(`[1.3] Final user ledger balance: ${finalBalance} cents ($${(finalBalance / 100).toFixed(2)}).\n`);

    await app.close();

    // 1.4 Run verify:invariants:live with NO cutoff
    console.log('[1.4] Running live invariant check on cold database with NO CUTOFF...');
    const report = await checkLedgerInvariants(prisma, {
      // Intentionally NO since/until cutoff to verify all historical/cold data
    });

    const allPassed =
      report.checks.a_txSumZero &&
      report.checks.b_accountBalancesMatchPostings &&
      report.checks.c_noForbiddenNegativeBalances &&
      report.checks.d_fillPostingBijection &&
      report.checks.e_openPositionQtyMatchesFills &&
      report.checks.f_portfolioConservation &&
      report.checks.g_withdrawalStateConsistency &&
      report.checks.h_depositStatusConsistency;

    console.log('\n=== COLD-START INVARIANT VERIFICATION REPORT ===');
    console.log(`Transactions:  ${report.counts.transactions}`);
    console.log(`Entries:       ${report.counts.entries}`);
    console.log(`Accounts:      ${report.counts.accounts}`);
    console.log(`Deposits:      ${report.counts.deposits}`);
    console.log(`Withdrawals:   ${report.counts.withdrawals}`);
    console.log(`Fills:         ${report.counts.fills}`);
    console.log(`OpenPositions: ${report.counts.openPositions}`);
    console.log(`Violations:    ${report.violations.length}`);
    console.log(`  [a] Every transaction postings sum to zero:           ${report.checks.a_txSumZero ? 'PASS' : 'FAIL'}`);
    console.log(`  [b] Every account balance equals sum of postings:     ${report.checks.b_accountBalancesMatchPostings ? 'PASS' : 'FAIL'}`);
    console.log(`  [c] No forbidden negative balances:                   ${report.checks.c_noForbiddenNegativeBalances ? 'PASS' : 'FAIL'}`);
    console.log(`  [d] Fill-posting bijection:                           ${report.checks.d_fillPostingBijection ? 'PASS' : 'FAIL'}`);
    console.log(`  [e] Open position qty matches fills:                  ${report.checks.e_openPositionQtyMatchesFills ? 'PASS' : 'FAIL'}`);
    console.log(`  [f] Portfolio conservation:                           ${report.checks.f_portfolioConservation ? 'PASS' : 'FAIL'}`);
    console.log(`  [g] Withdrawal state consistency:                     ${report.checks.g_withdrawalStateConsistency ? 'PASS' : 'FAIL'}`);
    console.log(`  [h] Deposit status consistency:                       ${report.checks.h_depositStatusConsistency ? 'PASS' : 'FAIL'}`);

    if (report.counts.fills < 1) {
      console.error(`[2.2] FAIL: Expected fills >= 1 on cold data, got ${report.counts.fills}`);
      process.exit(1);
    }
    if (report.counts.openPositions < 1) {
      console.error(`[2.2] FAIL: Expected openPositions >= 1 on cold data, got ${report.counts.openPositions}`);
      process.exit(1);
    }

    if (!allPassed || report.violations.length > 0) {
      console.error('[1.4] FAIL: Invariant violations detected on cold start:');
      for (const v of report.violations) {
        console.error(`  - [${v.code}] ${v.message}`);
      }
      process.exit(1);
    }

    console.log('\n>>> COLD-START REHEARSAL SUCCESSFUL: ALL INVARIANTS PASS WITH ZERO CUTOFF <<<\n');
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  runColdStartRehearsal()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[cold-start-rehearsal] Fatal error:', err);
      process.exit(1);
    });
}
