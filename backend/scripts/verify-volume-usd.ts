import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

export interface VolumeMismatch {
  model: string;
  id: string;
  field: string;
  floatValue: number | null | undefined;
  usdValue: number | null | undefined;
  delta: number;
}

export interface VolumeVerifyReport {
  totalChecked: number;
  mismatchCount: number;
  mismatches: VolumeMismatch[];
}

export async function runVerifyVolumeUsd(): Promise<VolumeVerifyReport> {
  console.log('--- Starting Volume/Liquidity USD Verification Sweep ---');

  const mismatches: VolumeMismatch[] = [];
  let totalChecked = 0;

  function check(
    model: string,
    id: string,
    field: string,
    floatVal: number | null | undefined,
    usdVal: number | null | undefined,
  ) {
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
    // Whole dollar rounding should be within 1.0 of the float value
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

  // 1. Markets
  const markets = await prisma.market.findMany();
  for (const m of markets) {
    check('Market', m.id, 'volumeUsd', m.volume, m.volumeUsd);
    check('Market', m.id, 'liquidityUsd', m.liquidity, m.liquidityUsd);
  }

  // 2. MarketSnapshots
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
  } else {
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
