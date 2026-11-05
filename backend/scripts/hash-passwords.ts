import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/auth/password.util';
import * as crypto from 'crypto';

const prisma = new PrismaClient();
export const MIGRATION_KEY = 'migration:hash-passwords:v1';

export async function runHashPasswordsMigration(force = false) {
  console.log(`[Migration] Starting batch password hashing (${MIGRATION_KEY})...`);

  // Check marker
  const marker = await prisma.migrationRecord.findUnique({
    where: { key: MIGRATION_KEY },
  });

  if (marker && !force) {
    console.log(`[Migration] Marker ${MIGRATION_KEY} already applied at ${marker.appliedAt.toISOString()}. Checking for any unhashed rows...`);
  }

  // Find every row where passwordAlgo is null
  const unhashedUsers = await prisma.user.findMany({
    where: {
      passwordAlgo: null,
    },
  });

  console.log(`[Migration] Found ${unhashedUsers.length} user(s) with passwordAlgo: null`);

  let processed = 0;
  for (const user of unhashedUsers) {
    const rawPassword = user.password || crypto.randomBytes(16).toString('hex');
    const hashedPassword = await hashPassword(rawPassword);

    await prisma.user.update({
      where: { id: user.id },
      data: {
        password: hashedPassword,
        passwordAlgo: 'argon2id',
      },
    });
    processed++;
  }

  // Upsert migration record
  await prisma.migrationRecord.upsert({
    where: { key: MIGRATION_KEY },
    update: {
      appliedAt: new Date(),
      details: {
        lastRunProcessed: processed,
        totalChecked: unhashedUsers.length,
      },
    },
    create: {
      key: MIGRATION_KEY,
      appliedAt: new Date(),
      details: {
        initialRunProcessed: processed,
      },
    },
  });

  console.log(`[Migration] Completed password hashing for ${processed} user(s).`);
  return { processed };
}

if (require.main === module) {
  const force = process.argv.includes('--force');
  runHashPasswordsMigration(force)
    .then(() => {
      console.log('[Migration] Finished successfully.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('[Migration Error]', err);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
