import { PrismaClient } from '@prisma/client';
import * as fs from 'fs';
import * as path from 'path';

function readDatabaseUrlFromEnvFile(filePath: string): string | undefined {
  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    const match = content.match(/^DATABASE_URL=["']?([^"'\r\n]+)["']?/m);
    return match?.[1];
  } catch {
    return undefined;
  }
}

async function main() {
  const isMemory = process.argv.includes('--db=memory');
  let memoryReplSet: any = null;
  let dbUrl = readDatabaseUrlFromEnvFile(path.resolve(__dirname, '../.env')) || process.env.DATABASE_URL;

  if (isMemory) {
    const { MongoMemoryReplSet } = require('mongodb-memory-server');
    memoryReplSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, name: 'rs0' },
    });
    const baseUri = memoryReplSet.getUri();
    const [hostPart, queryPart] = baseUri.split('?');
    const cleanHost = hostPart.endsWith('/') ? hostPart : `${hostPart}/`;
    dbUrl = `${cleanHost}koremarkets_wallets?${queryPart || 'replicaSet=rs0'}`;
  }

  const prisma = new PrismaClient(dbUrl ? { datasources: { db: { url: dbUrl } } } : undefined);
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
    if (memoryReplSet) {
      await memoryReplSet.stop().catch(() => {});
    }
  }
}

if (require.main === module) {
  main();
}
