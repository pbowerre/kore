import { PrismaClient } from '@prisma/client';
import { Test } from '@nestjs/testing';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from '../src/app.module';
import { AuthService } from '../src/auth/auth.service';
import { LedgerService } from '../src/ledger/ledger.service';
import { bootstrapSystem, getDatabaseUrl } from './bootstrap';
import { checkLedgerInvariants } from './assert-ledger-invariants';
import * as request from 'supertest';
import * as fs from 'fs';
import * as path from 'path';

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

    // 1.3 (b) Perform one deposit end to end ($50.00 = 5000 cents)
    console.log('[1.3] Performing real deposit end to end ($50.00)...');
    const depositTxHash = `0x${'a1'.repeat(32)}`;
    const depositAmountMinor = 5000; // $50.00
    const depositUnits = 50_000_000n; // 50 USDC 6dp
    const idempotencyKey = `deposit:${depositTxHash}:0`;

    // Double-entry deposit: DEBIT platform treasury, CREDIT user cash
    await ledgerService.deposit(
      createdUser.id,
      depositAmountMinor,
      idempotencyKey,
    );

    // Record Deposit row
    await prisma.deposit.create({
      data: {
        userId: createdUser.id,
        amountUnits: depositUnits,
        amountMinor: depositAmountMinor,
        txHash: depositTxHash,
        logIndex: 0,
        status: 'CONFIRMED',
        mode: 'LIVE',
        idempotencyKey,
      },
    });

    const userCashAcc = await ledgerService.getOrCreateUserCashAccount(createdUser.id, 'USD');
    const postDepositBalance = await ledgerService.balanceOf(userCashAcc.id);
    console.log(`[1.3] Deposit confirmed! User ledger balance: ${postDepositBalance} cents ($${(postDepositBalance / 100).toFixed(2)})`);

    // 1.3 (c) Perform one withdrawal end to end ($20.00 gross, $1.00 fee, $19.00 net)
    console.log('[1.3] Performing real withdrawal end to end ($20.00 gross)...');
    const destAddr = '0x000000000000000000000000000000000000dEaD';
    const withdrawalRes = await authService.createWithdrawal(createdUser.id, {
      amount: 20,
      destinationAddress: destAddr,
      password: testPassword,
    });

    const withdrawalId = withdrawalRes.withdrawal.id;
    console.log(`[1.3] Withdrawal created! ID: ${withdrawalId}, status: ${withdrawalRes.withdrawal.status}, feeMinor: ${withdrawalRes.withdrawal.feeMinor}`);

    // Settle withdrawal
    const settleTxHash = `0x${'b2'.repeat(32)}`;
    await prisma.withdrawal.update({
      where: { id: withdrawalId },
      data: { txHash: settleTxHash },
    });
    await ledgerService.settleWithdrawal(withdrawalId);
    console.log(`[1.3] Withdrawal settled! txHash: ${settleTxHash}`);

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
    console.log(`Transactions: ${report.counts.transactions}`);
    console.log(`Entries:      ${report.counts.entries}`);
    console.log(`Accounts:     ${report.counts.accounts}`);
    console.log(`Deposits:     ${report.counts.deposits}`);
    console.log(`Withdrawals:  ${report.counts.withdrawals}`);
    console.log(`Violations:   ${report.violations.length}`);
    console.log(`  [a] Every transaction postings sum to zero:           ${report.checks.a_txSumZero ? 'PASS' : 'FAIL'}`);
    console.log(`  [b] Every account balance equals sum of postings:     ${report.checks.b_accountBalancesMatchPostings ? 'PASS' : 'FAIL'}`);
    console.log(`  [c] No forbidden negative balances:                   ${report.checks.c_noForbiddenNegativeBalances ? 'PASS' : 'FAIL'}`);
    console.log(`  [d] Fill-posting bijection:                           ${report.checks.d_fillPostingBijection ? 'PASS' : 'FAIL'}`);
    console.log(`  [e] Open position qty matches fills:                  ${report.checks.e_openPositionQtyMatchesFills ? 'PASS' : 'FAIL'}`);
    console.log(`  [f] Portfolio conservation:                           ${report.checks.f_portfolioConservation ? 'PASS' : 'FAIL'}`);
    console.log(`  [g] Withdrawal state consistency:                     ${report.checks.g_withdrawalStateConsistency ? 'PASS' : 'FAIL'}`);
    console.log(`  [h] Deposit status consistency:                       ${report.checks.h_depositStatusConsistency ? 'PASS' : 'FAIL'}`);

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
