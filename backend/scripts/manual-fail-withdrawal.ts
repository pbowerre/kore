/**
 * Manual Escape Hatch: Fail a Stuck PENDING or REORGED Withdrawal
 *
 * Use when automated resubmit/cap logic is degraded or an operator needs to
 * immediately fail a stuck withdrawal, reverse WITHDRAWAL_SUSPENSE + FEE,
 * and restore the user's full cash balance (zero net loss).
 *
 * Usage:
 *   npm --prefix backend run withdraw:fail -- --id <withdrawalId> [--reason "Manual operator intervention"] [--dry-run]
 *
 * Flags:
 *   --id <id>         Required. Withdrawal ObjectId to fail.
 *   --reason <text>   Optional. Failure reason stored on the Withdrawal row.
 *   --dry-run         Print current withdrawal and account state without mutating the ledger.
 */
import 'dotenv/config';
import { PrismaService } from '../src/prisma/prisma.service';
import { LedgerService } from '../src/ledger/ledger.service';

function parseArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  const prefix = `${flag}=`;
  const eqArg = process.argv.find((a) => a.startsWith(prefix));
  return eqArg ? eqArg.slice(prefix.length) : undefined;
}

async function main() {
  const withdrawalId = parseArg('--id');
  const reason = parseArg('--reason') || 'MANUAL_ESCAPE_HATCH: Operator failed stuck withdrawal';
  const dryRun = process.argv.includes('--dry-run');

  if (!withdrawalId) {
    console.error('Usage: npm --prefix backend run withdraw:fail -- --id <withdrawalId> [--reason "..."] [--dry-run]');
    process.exit(1);
  }

  const prisma = new PrismaService();
  await prisma.$connect();
  const ledger = new LedgerService(prisma);

  try {
    const withdrawal = await prisma.withdrawal.findUnique({ where: { id: withdrawalId } });
    if (!withdrawal) {
      console.error(`Withdrawal not found: ${withdrawalId}`);
      process.exit(1);
    }

    const userCash = await ledger.getOrCreateUserCashAccount(withdrawal.userId, 'USD');
    const { fee, suspense } = await ledger.ensurePlatformAccounts('USD');
    const preUser = await ledger.balanceOf(userCash.id);
    const preFee = await ledger.balanceOf(fee.id);
    const preSuspense = await ledger.balanceOf(suspense.id);

    console.log(
      JSON.stringify(
        {
          dryRun,
          withdrawalId: withdrawal.id,
          userId: withdrawal.userId,
          status: withdrawal.status,
          attempts: withdrawal.attempts,
          nonce: withdrawal.nonce,
          amountMinor: withdrawal.amountMinor,
          feeMinor: withdrawal.feeMinor,
          netMinor: withdrawal.netMinor,
          reorgedAt: withdrawal.reorgedAt,
          createdAt: withdrawal.createdAt,
          preBalances: { userCash: preUser, fee: preFee, suspense: preSuspense },
        },
        null,
        2,
      ),
    );

    if (dryRun) {
      console.log('Dry-run mode: no changes written.');
      return;
    }

    const result = await ledger.failWithdrawal(withdrawal.id, reason);
    const postUser = await ledger.balanceOf(userCash.id);
    const postFee = await ledger.balanceOf(fee.id);
    const postSuspense = await ledger.balanceOf(suspense.id);

    console.log(
      JSON.stringify(
        {
          status: result.withdrawal.status,
          failureReason: result.withdrawal.failureReason,
          ledgerTxId: result.transaction.id,
          postBalances: { userCash: postUser, fee: postFee, suspense: postSuspense },
          deltas: {
            userCash: postUser - preUser,
            fee: postFee - preFee,
            suspense: postSuspense - preSuspense,
          },
        },
        null,
        2,
      ),
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('manual-fail-withdrawal failed:', err);
  process.exit(1);
});
