"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runBackfillVolumeUsd = runBackfillVolumeUsd;
const client_1 = require("@prisma/client");
const prisma = new client_1.PrismaClient();
async function runBackfillVolumeUsd(force = false) {
    console.log('--- Starting Volume/Liquidity USD Migration (migration:volume-usd:v1) ---');
    const existingMarker = await prisma.migrationRecord.findUnique({
        where: { key: 'migration:volume-usd:v1' },
    });
    if (existingMarker && !force) {
        console.log(`[Guard] Migration "migration:volume-usd:v1" was already applied at ${existingMarker.appliedAt.toISOString()}. ` +
            `Aborting execution to prevent duplicate processing. Pass --force to override.`);
        return existingMarker.details || {};
    }
    const counts = {};
    const markets = await prisma.market.findMany();
    let marketsUpdated = 0;
    for (const m of markets) {
        await prisma.market.update({
            where: { id: m.id },
            data: {
                volumeUsd: Math.round(m.volume),
                liquidityUsd: Math.round(m.liquidity),
            },
        });
        marketsUpdated++;
    }
    counts.markets = marketsUpdated;
    console.log(`[Backfill] Market: processed ${marketsUpdated} records...`);
    const snapshots = await prisma.marketSnapshot.findMany();
    let snapshotsUpdated = 0;
    for (const s of snapshots) {
        await prisma.marketSnapshot.update({
            where: { id: s.id },
            data: {
                volumeUsd: Math.round(s.volume),
                liquidityUsd: Math.round(s.liquidity),
            },
        });
        snapshotsUpdated++;
    }
    counts.marketSnapshots = snapshotsUpdated;
    console.log(`[Backfill] MarketSnapshot: processed ${snapshotsUpdated} records...`);
    await prisma.migrationRecord.upsert({
        where: { key: 'migration:volume-usd:v1' },
        update: { appliedAt: new Date(), details: counts },
        create: { key: 'migration:volume-usd:v1', details: counts },
    });
    console.log('--- Volume/Liquidity USD Backfill Completed Successfully ---');
    console.log(JSON.stringify(counts, null, 2));
    return counts;
}
if (require.main === module) {
    const force = process.argv.includes('--force');
    runBackfillVolumeUsd(force)
        .then(() => process.exit(0))
        .catch((err) => {
        console.error('[Backfill Error]', err);
        process.exit(1);
    });
}
//# sourceMappingURL=backfill-volume-usd.js.map