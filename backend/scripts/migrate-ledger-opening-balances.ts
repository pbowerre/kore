import { PrismaClient, LedgerOwnerType, LedgerAccountKind, LedgerEntryDirection } from '@prisma/client';

const prisma = new PrismaClient();

const MIGRATION_KEY = 'migration:ledger-open:v1';
const DEFAULT_CURRENCY = 'USD';
const PLATFORM_TREASURY_ID = 'treasury';
const FEE_ACCOUNT_ID = 'fee';

export interface MigrationSummary {
  applied: boolean;
  usersProcessed: number;
  totalMinorOpened: number;
  mismatches: Array<{ userId: string; cachedMinor: number; ledgerMinor: number }>;
}

export async function runOpeningBalancesMigration(force: boolean = false, forceReason?: string): Promise<MigrationSummary> {
  console.log('--- Starting Ledger Opening Balances Migration (Phase 1.4) ---');

  // 1. Check idempotency marker
  const existingRecord = await prisma.migrationRecord.findUnique({
    where: { key: MIGRATION_KEY },
  });

  if (existingRecord && !force) {
    console.log(`[Ledger Migration] Migration "${MIGRATION_KEY}" already applied at ${existingRecord.appliedAt.toISOString()}. Skipping (use --force with reason to re-run).`);
    // Run verification even when skipping to confirm 100% integrity
    const verifyResult = await verifyOpeningBalances();
    return {
      applied: false,
      usersProcessed: 0,
      totalMinorOpened: 0,
      mismatches: verifyResult.mismatches,
    };
  }

  if (existingRecord && force) {
    console.log(`[Ledger Migration] Running with --force. Stated reason: ${forceReason || 'Unspecified'}`);
  }

  // 2. Ensure Platform Treasury & Fee accounts exist
  const treasuryAccount = await prisma.ledgerAccount.upsert({
    where: {
      ownerType_ownerId_currency: {
        ownerType: LedgerOwnerType.PLATFORM,
        ownerId: PLATFORM_TREASURY_ID,
        currency: DEFAULT_CURRENCY,
      },
    },
    update: {},
    create: {
      ownerType: LedgerOwnerType.PLATFORM,
      ownerId: PLATFORM_TREASURY_ID,
      currency: DEFAULT_CURRENCY,
      kind: LedgerAccountKind.ASSET,
    },
  });

  await prisma.ledgerAccount.upsert({
    where: {
      ownerType_ownerId_currency: {
        ownerType: LedgerOwnerType.FEE,
        ownerId: FEE_ACCOUNT_ID,
        currency: DEFAULT_CURRENCY,
      },
    },
    update: {},
    create: {
      ownerType: LedgerOwnerType.FEE,
      ownerId: FEE_ACCOUNT_ID,
      currency: DEFAULT_CURRENCY,
      kind: LedgerAccountKind.REVENUE,
    },
  });

  // 3. Query all users
  const users = await prisma.user.findMany();
  console.log(`[Ledger Migration] Found ${users.length} total users to inspect for opening balances.`);

  let usersProcessed = 0;
  let totalMinorOpened = 0;

  for (const user of users) {
    // Each user receives an opening ledger balance equal to their current testBalanceMinor
    const openingAmountMinor = user.testBalanceMinor ?? 0;
    if (openingAmountMinor <= 0) {
      continue;
    }

    const idempotencyKey = `${MIGRATION_KEY}:${user.id}`;

    // Get or create user cash account
    const userAccount = await prisma.ledgerAccount.upsert({
      where: {
        ownerType_ownerId_currency: {
          ownerType: LedgerOwnerType.USER,
          ownerId: user.id,
          currency: DEFAULT_CURRENCY,
        },
      },
      update: {},
      create: {
        ownerType: LedgerOwnerType.USER,
        ownerId: user.id,
        currency: DEFAULT_CURRENCY,
        kind: LedgerAccountKind.LIABILITY,
      },
    });

    // Check if opening transaction already posted
    const existingTx = await prisma.ledgerTransaction.findUnique({
      where: { idempotencyKey },
    });

    if (!existingTx) {
      await prisma.$transaction(async (tx) => {
        await tx.ledgerTransaction.create({
          data: {
            idempotencyKey,
            currency: DEFAULT_CURRENCY,
            refType: 'OPENING_BALANCE',
            refId: user.id,
            entries: {
              create: [
                {
                  accountId: treasuryAccount.id,
                  direction: LedgerEntryDirection.DEBIT,
                  amountMinor: openingAmountMinor,
                },
                {
                  accountId: userAccount.id,
                  direction: LedgerEntryDirection.CREDIT,
                  amountMinor: openingAmountMinor,
                },
              ],
            },
          },
        });
      });
      usersProcessed++;
      totalMinorOpened += openingAmountMinor;
    }
  }

  console.log(`[Ledger Migration] Successfully created opening transactions for ${usersProcessed} users (${totalMinorOpened} cents total).`);

  // 4. Record marker in MigrationRecord
  await prisma.migrationRecord.upsert({
    where: { key: MIGRATION_KEY },
    update: {
      appliedAt: new Date(),
      details: {
        usersProcessed,
        totalMinorOpened,
        reason: force ? forceReason : 'Initial opening balances backfill',
      },
    },
    create: {
      key: MIGRATION_KEY,
      appliedAt: new Date(),
      details: {
        usersProcessed,
        totalMinorOpened,
      },
    },
  });

  // 5. Verification: assert balanceOf(userAccount) === user.testBalanceMinor for every user
  const verifyResult = await verifyOpeningBalances();

  if (verifyResult.mismatches.length > 0) {
    console.error(`[Ledger Migration] CRITICAL: ${verifyResult.mismatches.length} balance mismatches detected! Blocking phase.`);
    throw new Error(`Ledger opening balance verification failed with ${verifyResult.mismatches.length} mismatches.`);
  }

  console.log(`[Ledger Migration] All ${verifyResult.totalChecked} users verified! 100% opening balance match.`);

  return {
    applied: true,
    usersProcessed,
    totalMinorOpened,
    mismatches: [],
  };
}

export async function verifyOpeningBalances(): Promise<{
  totalChecked: number;
  mismatches: Array<{ userId: string; cachedMinor: number; ledgerMinor: number }>;
}> {
  console.log('--- Verifying Ledger Opening Balances Against User Caches ---');
  const users = await prisma.user.findMany();
  const mismatches: Array<{ userId: string; cachedMinor: number; ledgerMinor: number }> = [];

  for (const user of users) {
    const userAccount = await prisma.ledgerAccount.findUnique({
      where: {
        ownerType_ownerId_currency: {
          ownerType: LedgerOwnerType.USER,
          ownerId: user.id,
          currency: DEFAULT_CURRENCY,
        },
      },
    });

    let ledgerBalanceMinor = 0;
    if (userAccount) {
      const entries = await prisma.ledgerEntry.findMany({
        where: { accountId: userAccount.id },
        select: { direction: true, amountMinor: true },
      });
      ledgerBalanceMinor = entries.reduce(
        (sum, e) => sum + (e.direction === LedgerEntryDirection.CREDIT ? e.amountMinor : -e.amountMinor),
        0,
      );
    }

    const expectedMinor = user.testBalanceMinor ?? 0;
    if (ledgerBalanceMinor !== expectedMinor) {
      mismatches.push({
        userId: user.id,
        cachedMinor: expectedMinor,
        ledgerMinor: ledgerBalanceMinor,
      });
    }
  }

  console.log(`[Verify Ledger] Total users checked: ${users.length}`);
  console.log(`[Verify Ledger] Total mismatches found: ${mismatches.length}`);

  return {
    totalChecked: users.length,
    mismatches,
  };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const force = args.includes('--force');
  const reasonIdx = args.indexOf('--reason');
  const forceReason = reasonIdx !== -1 ? args[reasonIdx + 1] : undefined;

  runOpeningBalancesMigration(force, forceReason)
    .then((res) => {
      if (res.mismatches.length > 0) {
        process.exit(1);
      }
      process.exit(0);
    })
    .catch((err) => {
      console.error('[Ledger Migration Error]', err);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
