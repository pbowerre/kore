import * as fs from 'fs';
import * as path from 'path';

// Load .env if DATABASE_URL is not already set
if (!process.env.DATABASE_URL) {
  const envPath = path.resolve(__dirname, '../.env');
  if (fs.existsSync(envPath)) {
    const envContent = fs.readFileSync(envPath, 'utf8');
    for (const line of envContent.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx > 0) {
        const key = trimmed.slice(0, eqIdx).trim();
        const val = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
        if (!process.env[key]) {
          process.env[key] = val;
        }
      }
    }
  }
}

import { LedgerService, PhaseMetric } from '../src/ledger/ledger.service';
import { PrismaService } from '../src/prisma/prisma.service';

async function runReconcile() {
  console.log('--- Starting Ledger Reconciliation Sweep ---');
  const allMetrics: PhaseMetric[] = [];
  const prismaService = new PrismaService();
  prismaService.enableQueryCounting(true);
  await prismaService.$connect();

  const ledgerService = new LedgerService(prismaService);
  await ledgerService.onModuleInit();

  const report = await ledgerService.reconcile();
  if (report.metrics) {
    allMetrics.push(...report.metrics);
  }

  console.log(`[Reconcile] Total user accounts checked: ${report.totalUsersChecked}`);
  console.log(`[Reconcile] Total mismatches found: ${report.mismatchCount}`);

  // Fetch Platform Treasury, Fee, and PnL accounts
  const tPlat = performance.now();
  const qPlat = prismaService.queryCount;
  const { treasury, fee, pnl } = await ledgerService.ensurePlatformAccounts('USD');
  const platBalances = await ledgerService.batchBalanceOf([
    { id: treasury.id, kind: treasury.kind },
    { id: fee.id, kind: fee.kind },
    { id: pnl.id, kind: pnl.kind },
  ]);
  const treasuryBal = platBalances.get(treasury.id) || 0;
  const feeBal = platBalances.get(fee.id) || 0;
  const pnlBal = platBalances.get(pnl.id) || 0;
  const oldConventionTreasuryBal = -treasuryBal;
  allMetrics.push({
    phase: 'platform accounts check',
    durationMs: performance.now() - tPlat,
    dbQueries: prismaService.queryCount - qPlat,
  });

  console.log(`[Reconcile] Platform Treasury balance (normal ASSET DEBIT-CREDIT): ${treasuryBal} cents ($${(treasuryBal / 100).toFixed(2)})`);
  console.log(`[Reconcile] Platform Treasury balance (old-convention CREDIT-DEBIT): ${oldConventionTreasuryBal} cents ($${(oldConventionTreasuryBal / 100).toFixed(2)}) [Negative Treasury Record]`);
  console.log(`[Reconcile] Platform Fee balance (normal REVENUE CREDIT-DEBIT): ${feeBal} cents ($${(feeBal / 100).toFixed(2)})`);
  console.log(`[Reconcile] Platform PnL balance (normal EXPENSE DEBIT-CREDIT): ${pnlBal} cents ($${(pnlBal / 100).toFixed(2)})`);
  console.log(`[Reconcile] Position cost vs Agent cash mismatches: ${report.positionMismatches?.length ?? 0}`);

  // Final sum
  const tFinal = performance.now();
  const qFinal = prismaService.queryCount;
  const totalSum = await ledgerService.sumAllBalances();
  allMetrics.push({
    phase: 'final sum',
    durationMs: performance.now() - tFinal,
    dbQueries: prismaService.queryCount - qFinal,
  });
  console.log(`[Reconcile] Total sum across all accounts (sumAllBalances): ${totalSum} cents`);

  // Teardown
  const tTeardown = performance.now();
  const qTeardown = prismaService.queryCount;
  await prismaService.$disconnect();
  allMetrics.push({
    phase: 'teardown',
    durationMs: performance.now() - tTeardown,
    dbQueries: prismaService.queryCount - qTeardown,
  });

  // Print instrumented performance table
  console.log('\n=== RECONCILE PERFORMANCE PROFILE ===');
  console.log('| Phase | Duration (ms) | DB Round Trips |');
  console.log('| :--- | :--- | :--- |');
  for (const m of allMetrics) {
    console.log(`| ${m.phase} | ${m.durationMs.toFixed(2)} ms | ${m.dbQueries} |`);
  }
  const totalDuration = allMetrics.reduce((s, m) => s + m.durationMs, 0);
  const totalQueries = allMetrics.reduce((s, m) => s + m.dbQueries, 0);
  console.log(`| **TOTAL** | **${totalDuration.toFixed(2)} ms** | **${totalQueries}** |\n`);

  if (report.mismatchCount > 0 || (report.positionMismatches && report.positionMismatches.length > 0)) {
    console.error('[Reconcile] Mismatches detected:');
    if (report.mismatchCount > 0) console.error(JSON.stringify(report.mismatches, null, 2));
    if (report.positionMismatches && report.positionMismatches.length > 0) {
      console.error(JSON.stringify(report.positionMismatches, null, 2));
    }
    process.exit(1);
  } else {
    console.log('[Reconcile] 100% match! Every cached balance is equal to its ledger sum.');
    process.exit(0);
  }
}

runReconcile().catch((err) => {
  console.error('[Reconcile Error]', err);
  process.exit(1);
});
