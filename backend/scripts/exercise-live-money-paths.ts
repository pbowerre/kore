import * as fs from 'fs';
import * as path from 'path';
import { PrismaClient } from '@prisma/client';
import { LedgerService } from '../src/ledger/ledger.service';

function readDatabaseUrlFromEnvFile(filePath: string): string | undefined {
  const content = fs.readFileSync(filePath, 'utf-8');
  const match = content.match(/^DATABASE_URL=["']?([^"'\r\n]+)["']?/m);
  return match?.[1];
}

async function main() {
  const envUrl = readDatabaseUrlFromEnvFile(path.resolve(__dirname, '../.env'));
  const dbUrl = envUrl || process.env.DATABASE_URL;
  if (!dbUrl) {
    console.error('No DATABASE_URL found!');
    process.exit(1);
  }

  const prisma = new PrismaClient({
    datasources: { db: { url: dbUrl } },
  });

  const ledger = new LedgerService(prisma as any);
  await ledger.onModuleInit();

  const timestamp = Date.now();
  const testEmail = `live-audit-path-verifier-${timestamp}@koremarkets.internal`;

  // 1. Create or find verification user
  let user = await prisma.user.create({
    data: {
      email: testEmail,
      name: 'Live Audit Path Verifier',
      plan: 'PREMIUM',
      mode: 'LIVE',
      liveBalance: 0,
      liveBalanceMinor: 0,
    },
  });

  console.log(`Created live audit verification user: ${user.id} (${user.email})`);

  // 2. Exercise real deposit path
  const depositKey = `live-audit-deposit-${timestamp}`;
  const depositAmountMinor = 5000; // $50.00

  await prisma.deposit.create({
    data: {
      userId: user.id,
      idempotencyKey: depositKey,
      amountMinor: depositAmountMinor,
      creditedMinor: depositAmountMinor,
      mode: 'LIVE',
      status: 'CONFIRMED',
      txHash: `0x${'da'.repeat(32)}`,
    },
  });

  const depResult = await ledger.deposit(user.id, depositAmountMinor, depositKey);
  console.log(`Successfully created and ledgered live deposit: ${depositAmountMinor} cents (newBalance: ${depResult.newBalanceMinor})`);

  // 3. Exercise real withdrawal path
  const withdrawKey = `live-audit-withdraw-${timestamp}`;
  const withdrawGrossMinor = 2000; // $20.00
  const withdrawFeeMinor = 100; // $1.00
  const withdrawNetMinor = 1900; // $19.00
  const destAddress = '0x1234567890123456789012345678901234567890';

  const withResult = await ledger.createWithdrawal({
    userId: user.id,
    grossAmountMinor: withdrawGrossMinor,
    feeMinor: withdrawFeeMinor,
    netMinor: withdrawNetMinor,
    destinationAddress: destAddress,
    idempotencyKey: withdrawKey,
  });

  console.log(`Successfully created and ledgered live withdrawal: ID ${withResult.withdrawal.id}, gross: ${withdrawGrossMinor}, fee: ${withdrawFeeMinor}, net: ${withdrawNetMinor}`);

  await prisma.$disconnect();
  console.log('Live empty paths successfully exercised with real double-entry records.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
