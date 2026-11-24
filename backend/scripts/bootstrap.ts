import { PrismaClient, LedgerOwnerType, LedgerAccountKind } from '@prisma/client';
import {
  LedgerService,
  DEFAULT_CURRENCY,
  PLATFORM_TREASURY_ID,
  FEE_ACCOUNT_ID,
  PLATFORM_PNL_ID,
  WITHDRAWAL_SUSPENSE_ACCOUNT_ID,
} from '../src/ledger/ledger.service';
import * as fs from 'fs';
import * as path from 'path';

export function getDatabaseUrl(): string {
  const envPath = path.resolve(__dirname, '../.env');
  if (fs.existsSync(envPath)) {
    const content = fs.readFileSync(envPath, 'utf8');
    const match = content.match(/^DATABASE_URL=["']?([^"'\r\n]+)["']?/m);
    if (match?.[1]) {
      process.env.DATABASE_URL = match[1];
      return match[1];
    }
  }
  return process.env.DATABASE_URL || '';
}

export async function bootstrapSystem(prisma: PrismaClient) {
  console.log('[bootstrap] Running idempotent system accounts bootstrap...');

  // 1. Ensure compound index on LedgerAccount
  try {
    await (prisma as any).$runCommandRaw({
      createIndexes: 'LedgerAccount',
      indexes: [
        {
          key: { ownerType: 1, ownerId: 1, currency: 1 },
          name: 'ownerType_ownerId_currency',
          unique: true,
        },
      ],
    });
  } catch (err: any) {
    // Ignore index exists error in Mongo
  }

  // 2. Ensure platform system accounts
  const ledger = new LedgerService(prisma as any);
  const platformAccounts = await ledger.ensurePlatformAccounts(DEFAULT_CURRENCY);

  // 3. Assert all system accounts exist in database
  const requiredAccounts = [
    { ownerType: LedgerOwnerType.PLATFORM, ownerId: PLATFORM_TREASURY_ID, kind: LedgerAccountKind.ASSET },
    { ownerType: LedgerOwnerType.FEE, ownerId: FEE_ACCOUNT_ID, kind: LedgerAccountKind.REVENUE },
    { ownerType: LedgerOwnerType.PLATFORM, ownerId: PLATFORM_PNL_ID, kind: LedgerAccountKind.EXPENSE },
    { ownerType: LedgerOwnerType.WITHDRAWAL_SUSPENSE, ownerId: WITHDRAWAL_SUSPENSE_ACCOUNT_ID, kind: LedgerAccountKind.LIABILITY },
  ];

  const foundAccounts = await prisma.ledgerAccount.findMany({
    where: {
      currency: DEFAULT_CURRENCY,
    },
  });

  const missing: string[] = [];
  for (const req of requiredAccounts) {
    const exists = foundAccounts.some(
      (a) => a.ownerType === req.ownerType && a.ownerId === req.ownerId && a.kind === req.kind,
    );
    if (!exists) {
      missing.push(`${req.ownerType}:${req.ownerId} (${req.kind})`);
    }
  }

  if (missing.length > 0) {
    throw new Error(`[bootstrap] Missing required system accounts after bootstrap: ${missing.join(', ')}`);
  }

  console.log('\n=== POST-BOOTSTRAP SYSTEM ACCOUNTS ===');
  for (const acc of foundAccounts) {
    console.log(
      `  • ID: ${acc.id} | ownerType: ${acc.ownerType.padEnd(20)} | ownerId: ${acc.ownerId.padEnd(22)} | kind: ${acc.kind.padEnd(10)} | currency: ${acc.currency}`,
    );
  }
  console.log(`[bootstrap] Verified all ${foundAccounts.length} system accounts exist post-bootstrap.\n`);

  return platformAccounts;
}

if (require.main === module) {
  const dbUrl = getDatabaseUrl();
  const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
  bootstrapSystem(prisma)
    .then(async () => {
      await prisma.$disconnect();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('[bootstrap] Fatal bootstrap error:', err);
      await prisma.$disconnect();
      process.exit(1);
    });
}
