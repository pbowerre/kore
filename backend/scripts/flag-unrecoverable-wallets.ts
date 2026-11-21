import { PrismaClient } from '@prisma/client';

async function main() {
  const prisma = new PrismaClient();
  console.log('[Migration] Scanning for legacy unrecoverable randomBytes wallets...');

  try {
    const unrecoverableWallets = await prisma.wallet.findMany({
      where: {
        OR: [
          { derivationIndex: null },
          { encryptedPrivateKey: null },
        ],
      },
    });

    console.log(`[Migration] Found ${unrecoverableWallets.length} unrecoverable wallets.`);

    if (unrecoverableWallets.length > 0) {
      const updateResult = await prisma.wallet.updateMany({
        where: {
          OR: [
            { derivationIndex: null },
            { encryptedPrivateKey: null },
          ],
        },
        data: {
          isUnrecoverable: true,
          status: 'DEPOSIT_ADDRESS_UNRECOVERABLE',
        },
      });

      console.log(`[Migration] Flagged ${updateResult.count} wallets with DEPOSIT_ADDRESS_UNRECOVERABLE.`);
    } else {
      console.log('[Migration] No unrecoverable wallets detected. All wallets have valid derivation paths.');
    }
  } catch (error) {
    console.error('[Migration] Failed to flag unrecoverable wallets:', error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main();
}
