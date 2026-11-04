"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runVerifyVolumeUsd = runVerifyVolumeUsd;
const client_1 = require("@prisma/client");
const prisma = new client_1.PrismaClient();
async function runVerifyVolumeUsd() {
    console.log('--- Starting Volume/Liquidity USD Verification Sweep ---');
    const mismatches = [];
    let totalChecked = 0;
    function check(model, id, field, floatVal, usdVal) {
        totalChecked++;
        if (floatVal === null || floatVal === undefined) {
            if (usdVal !== null && usdVal !== undefined && usdVal !== 0) {
                mismatches.push({
                    model,
                    id,
                    field,
                    floatValue: floatVal,
                    usdValue: usdVal,
                    delta: Math.abs(usdVal),
                });
            }
            return;
        }
        if (usdVal === null || usdVal === undefined) {
            mismatches.push({
                model,
                id,
                field,
                floatValue: floatVal,
                usdValue: usdVal,
                delta: Math.abs(floatVal),
            });
            return;
        }
        const delta = Math.abs(usdVal - floatVal);
        if (delta > 1.001) {
            mismatches.push({
                model,
                id,
                field,
                floatValue: floatVal,
                usdValue: usdVal,
                delta,
            });
        }
    }
    const markets = await prisma.market.findMany();
    for (const m of markets) {
        check('Market', m.id, 'volumeUsd', m.volume, m.volumeUsd);
        check('Market', m.id, 'liquidityUsd', m.liquidity, m.liquidityUsd);
    }
    const snapshots = await prisma.marketSnapshot.findMany();
    for (const s of snapshots) {
        check('MarketSnapshot', s.id, 'volumeUsd', s.volume, s.volumeUsd);
        check('MarketSnapshot', s.id, 'liquidityUsd', s.liquidity, s.liquidityUsd);
    }
    console.log(`[Verify] Total volume/liquidity fields checked: ${totalChecked}`);
    console.log(`[Verify] Total mismatches found: ${mismatches.length}`);
    if (mismatches.length > 0) {
        console.error('[Verify] Mismatches detected:');
        console.error(JSON.stringify(mismatches, null, 2));
    }
    else {
        console.log('[Verify] 100% integrity verified! All volume/liquidity values match whole dollars within $1.');
    }
    return {
        totalChecked,
        mismatchCount: mismatches.length,
        mismatches,
    };
}
if (require.main === module) {
    runVerifyVolumeUsd()
        .then((report) => {
        if (report.mismatchCount > 0) {
            process.exit(1);
        }
        process.exit(0);
    })
        .catch((err) => {
        console.error('[Verify Error]', err);
        process.exit(1);
    });
}
//# sourceMappingURL=verify-volume-usd.js.map