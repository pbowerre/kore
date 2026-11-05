import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

export interface MigrationSummary {
  marketsMigrated: number;
  snapshotsMigrated: number;
  tradesMigrated: number;
  positionsMigrated: number;
  bookLevelsMigrated: number;
}

export async function runPriceMillsMigration(
  force = false,
  client?: PrismaClient,
): Promise<MigrationSummary> {
  const db = client ?? prisma;
  console.log('--- Starting Price Mills Migration (migration:price-mills:v1) ---');

  // 1. Idempotency Guard via MigrationRecord
  const existingMarker = await db.migrationRecord.findUnique({
    where: { key: 'migration:price-mills:v1' },
  });

  if (existingMarker && !force) {
    console.log(
      `[Guard] Migration "migration:price-mills:v1" was already applied at ${existingMarker.appliedAt.toISOString()}. ` +
      `Aborting execution to prevent duplicate processing. Pass force=true to override.`
    );
    return (existingMarker.details as unknown as MigrationSummary) || {
      marketsMigrated: 0,
      snapshotsMigrated: 0,
      tradesMigrated: 0,
      positionsMigrated: 0,
      bookLevelsMigrated: 0,
    };
  }

  const summary: MigrationSummary = {
    marketsMigrated: 0,
    snapshotsMigrated: 0,
    tradesMigrated: 0,
    positionsMigrated: 0,
    bookLevelsMigrated: 0,
  };

  try {
    // 2. Market: yesPriceMinor -> yesPriceMillis (x10), noPriceMinor -> noPriceMillis (x10)
    const marketRes: any = await db.$runCommandRaw({
      update: 'Market',
      updates: [
        {
          q: { yesPriceMinor: { $exists: true } },
          u: [
            {
              $set: {
                yesPriceMillis: { $multiply: ['$yesPriceMinor', 10] },
                noPriceMillis: { $multiply: ['$noPriceMinor', 10] },
              },
            },
            {
              $unset: ['yesPriceMinor', 'noPriceMinor'],
            },
          ],
          multi: true,
        },
      ],
    });
    summary.marketsMigrated = marketRes.nModified || marketRes.n || 0;
    console.log(`[Migration] Market: migrated ${summary.marketsMigrated} records.`);

    // 3. MarketSnapshot: yesPriceMinor -> yesPriceMillis (x10), noPriceMinor -> noPriceMillis (x10)
    const snapshotRes: any = await db.$runCommandRaw({
      update: 'MarketSnapshot',
      updates: [
        {
          q: { yesPriceMinor: { $exists: true } },
          u: [
            {
              $set: {
                yesPriceMillis: { $multiply: ['$yesPriceMinor', 10] },
                noPriceMillis: { $multiply: ['$noPriceMinor', 10] },
              },
            },
            {
              $unset: ['yesPriceMinor', 'noPriceMinor'],
            },
          ],
          multi: true,
        },
      ],
    });
    summary.snapshotsMigrated = snapshotRes.nModified || snapshotRes.n || 0;
    console.log(`[Migration] MarketSnapshot: migrated ${summary.snapshotsMigrated} records.`);

    // 4. Trade: priceMinor -> priceMillis (x10), fillVwapMinor -> fillVwapMillis (x10)
    const tradeRes: any = await db.$runCommandRaw({
      update: 'Trade',
      updates: [
        {
          q: { priceMinor: { $exists: true } },
          u: [
            {
              $set: {
                priceMillis: { $multiply: ['$priceMinor', 10] },
                fillVwapMillis: {
                  $cond: {
                    if: { $ne: [{ $type: '$fillVwapMinor' }, 'missing'] },
                    then: { $multiply: [{ $ifNull: ['$fillVwapMinor', 0] }, 10] },
                    else: 0,
                  },
                },
              },
            },
            {
              $unset: ['priceMinor', 'fillVwapMinor'],
            },
          ],
          multi: true,
        },
      ],
    });
    summary.tradesMigrated = tradeRes.nModified || tradeRes.n || 0;
    console.log(`[Migration] Trade: migrated ${summary.tradesMigrated} records.`);

    // 5. Position: averageEntryPriceMinor -> averageEntryPriceMillis (x10), currentPriceMinor -> currentPriceMillis (x10)
    const posRes: any = await db.$runCommandRaw({
      update: 'Position',
      updates: [
        {
          q: { averageEntryPriceMinor: { $exists: true } },
          u: [
            {
              $set: {
                averageEntryPriceMillis: { $multiply: ['$averageEntryPriceMinor', 10] },
                currentPriceMillis: { $multiply: ['$currentPriceMinor', 10] },
              },
            },
            {
              $unset: ['averageEntryPriceMinor', 'currentPriceMinor'],
            },
          ],
          multi: true,
        },
      ],
    });
    summary.positionsMigrated = posRes.nModified || posRes.n || 0;
    console.log(`[Migration] Position: migrated ${summary.positionsMigrated} records.`);

    // 6. BookLevel: priceMinor -> priceMillis (x10), qtyMilli -> qty (round(qtyMilli / 1000))
    const bookLevelRes: any = await db.$runCommandRaw({
      update: 'BookLevel',
      updates: [
        {
          q: { priceMinor: { $exists: true } },
          u: [
            {
              $set: {
                priceMillis: { $multiply: ['$priceMinor', 10] },
                qty: {
                  $cond: {
                    if: { $ne: [{ $type: '$qtyMilli' }, 'missing'] },
                    then: { $round: [{ $divide: ['$qtyMilli', 1000] }, 0] },
                    else: 0,
                  },
                },
              },
            },
            {
              $unset: ['priceMinor', 'qtyMilli'],
            },
          ],
          multi: true,
        },
      ],
    });
    summary.bookLevelsMigrated = bookLevelRes.nModified || bookLevelRes.n || 0;
    console.log(`[Migration] BookLevel: migrated ${summary.bookLevelsMigrated} records.`);

    // 7. Record migration completion in MigrationRecord
    await db.migrationRecord.upsert({
      where: { key: 'migration:price-mills:v1' },
      create: {
        key: 'migration:price-mills:v1',
        details: summary as any,
      },
      update: {
        appliedAt: new Date(),
        details: summary as any,
      },
    });

    console.log('--- Migration migration:price-mills:v1 Completed Successfully ---');
    return summary;
  } catch (err: any) {
    console.error('Migration failed:', err);
    throw err;
  }
}

if (require.main === module) {
  const force = process.argv.includes('--force');
  runPriceMillsMigration(force)
    .then(() => prisma.$disconnect())
    .catch(async (e) => {
      console.error(e);
      await prisma.$disconnect();
      process.exit(1);
    });
}
