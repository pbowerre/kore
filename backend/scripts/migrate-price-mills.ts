import { PrismaClient } from '@prisma/client';
import { QuantService } from '../src/trading/quant.service';

const prisma = new PrismaClient();

export const MIGRATION_KEY = 'migration:price-mills:v2';

export type ClassificationType = 'STILL_CENTS' | 'ALREADY_MILLS' | 'AMBIGUOUS';

export interface RowClassification {
  id: string;
  classification: ClassificationType;
  floatValue: number | null | undefined;
  intValue: number | null | undefined;
  fieldSource: string;
  reason?: string;
}

export interface ModelScanResult {
  total: number;
  stillCents: number;
  alreadyMills: number;
  ambiguous: number;
  ambiguousRows: RowClassification[];
}

export interface SniffReport {
  markets: ModelScanResult;
  trades: ModelScanResult;
  positions: ModelScanResult;
  bookLevels: { skipped: true; reason: string };
}

export interface MigrationV2Summary {
  applied: boolean;
  dryRun: boolean;
  sniffReport: SniffReport;
  marketsConverted: number;
  tradesConverted: number;
  positionsConverted: number;
  bookLevelsSkipped: true;
}

/**
 * Classifies a single row:
 * - float * 100 ≈ intVal  -> STILL_CENTS
 * - float * 1000 ≈ intVal -> ALREADY_MILLS
 * - neither               -> AMBIGUOUS
 */
export function classifyPriceRow(
  id: string,
  floatVal: number | null | undefined,
  intVal: number | null | undefined,
  fieldSource: string,
): RowClassification {
  if (intVal === undefined || intVal === null) {
    return {
      id,
      classification: 'AMBIGUOUS',
      floatValue: floatVal,
      intValue: intVal,
      fieldSource,
      reason: 'Integer price field is missing or null',
    };
  }

  if (floatVal === undefined || floatVal === null || floatVal <= 0) {
    return {
      id,
      classification: 'AMBIGUOUS',
      floatValue: floatVal,
      intValue: intVal,
      fieldSource,
      reason: `Float price is missing or zero (float: ${floatVal}, int: ${intVal})`,
    };
  }

  const centsExpected = Math.round(floatVal * 100);
  const millsExpected = Math.round(floatVal * 1000);

  const distCents = Math.abs(centsExpected - intVal);
  const distMills = Math.abs(millsExpected - intVal);

  // A value is STILL_CENTS if it's within 2 cents of centsExpected and significantly closer to cents than mills
  const isCents = distCents <= 2 && distCents < distMills;

  // A value is ALREADY_MILLS if it's within 10 mills (1 cent) of millsExpected and closer to mills than cents
  const isMills = distMills <= 10 && distMills < distCents;

  if (isCents && !isMills) {
    return { id, classification: 'STILL_CENTS', floatValue: floatVal, intValue: intVal, fieldSource };
  }
  if (isMills && !isCents) {
    return { id, classification: 'ALREADY_MILLS', floatValue: floatVal, intValue: intVal, fieldSource };
  }

  return {
    id,
    classification: 'AMBIGUOUS',
    floatValue: floatVal,
    intValue: intVal,
    fieldSource,
    reason: `Neither cents (${centsExpected}) nor mills (${millsExpected}) match int value ${intVal}`,
  };
}

/**
 * Helper to fetch all documents from a MongoDB collection using raw command
 */
async function fetchAllRaw(client: PrismaClient, collection: string): Promise<any[]> {
  const docs: any[] = [];
  const res: any = await client.$runCommandRaw({
    find: collection,
    filter: {},
    batchSize: 1000,
  });
  let batch = res.cursor?.firstBatch || [];
  docs.push(...batch);
  let cursorId = res.cursor?.id;

  while (cursorId && String(cursorId) !== '0') {
    const getMoreRes: any = await client.$runCommandRaw({
      getMore: cursorId,
      collection,
      batchSize: 1000,
    });
    batch = getMoreRes.cursor?.nextBatch || [];
    docs.push(...batch);
    cursorId = getMoreRes.cursor?.id;
    if (batch.length === 0) break;
  }

  return docs;
}

/**
 * Performs sniffing scan across Market, Trade, Position
 */
export async function sniffAllModels(client: PrismaClient): Promise<{
  report: SniffReport;
  rawMarkets: any[];
  rawTrades: any[];
  rawPositions: any[];
  marketClassifications: Map<string, RowClassification>;
  tradeClassifications: Map<string, RowClassification>;
  positionClassifications: Map<string, RowClassification>;
}> {
  const rawMarkets = await fetchAllRaw(client, 'Market');
  const rawTrades = await fetchAllRaw(client, 'Trade');
  const rawPositions = await fetchAllRaw(client, 'Position');

  const marketClassifications = new Map<string, RowClassification>();
  const tradeClassifications = new Map<string, RowClassification>();
  const positionClassifications = new Map<string, RowClassification>();

  // 1. Markets
  const marketResult: ModelScanResult = { total: rawMarkets.length, stillCents: 0, alreadyMills: 0, ambiguous: 0, ambiguousRows: [] };
  for (const m of rawMarkets) {
    const id = m._id?.$oid || String(m._id);
    const intVal = m.yesPriceMillis !== undefined ? m.yesPriceMillis : m.yesPriceMinor;
    const fieldSource = m.yesPriceMillis !== undefined ? 'yesPriceMillis' : 'yesPriceMinor';
    const row = classifyPriceRow(id, m.yesPrice, intVal, fieldSource);
    marketClassifications.set(id, row);

    if (row.classification === 'STILL_CENTS') marketResult.stillCents++;
    else if (row.classification === 'ALREADY_MILLS') marketResult.alreadyMills++;
    else {
      marketResult.ambiguous++;
      marketResult.ambiguousRows.push(row);
    }
  }

  // 2. Trades
  const tradeResult: ModelScanResult = { total: rawTrades.length, stillCents: 0, alreadyMills: 0, ambiguous: 0, ambiguousRows: [] };
  for (const t of rawTrades) {
    const id = t._id?.$oid || String(t._id);
    const intVal = t.priceMillis !== undefined ? t.priceMillis : t.priceMinor;
    const fieldSource = t.priceMillis !== undefined ? 'priceMillis' : 'priceMinor';
    const row = classifyPriceRow(id, t.price, intVal, fieldSource);
    tradeClassifications.set(id, row);

    if (row.classification === 'STILL_CENTS') tradeResult.stillCents++;
    else if (row.classification === 'ALREADY_MILLS') tradeResult.alreadyMills++;
    else {
      tradeResult.ambiguous++;
      tradeResult.ambiguousRows.push(row);
    }
  }

  // 3. Positions
  const posResult: ModelScanResult = { total: rawPositions.length, stillCents: 0, alreadyMills: 0, ambiguous: 0, ambiguousRows: [] };
  for (const p of rawPositions) {
    const id = p._id?.$oid || String(p._id);
    const intVal = p.averageEntryPriceMillis !== undefined ? p.averageEntryPriceMillis : p.averageEntryPriceMinor;
    const fieldSource = p.averageEntryPriceMillis !== undefined ? 'averageEntryPriceMillis' : 'averageEntryPriceMinor';
    const row = classifyPriceRow(id, p.averageEntryPrice, intVal, fieldSource);
    positionClassifications.set(id, row);

    if (row.classification === 'STILL_CENTS') posResult.stillCents++;
    else if (row.classification === 'ALREADY_MILLS') posResult.alreadyMills++;
    else {
      posResult.ambiguous++;
      posResult.ambiguousRows.push(row);
    }
  }

  const report: SniffReport = {
    markets: marketResult,
    trades: tradeResult,
    positions: posResult,
    bookLevels: {
      skipped: true,
      reason: 'BookLevel records are ephemeral, recreated per cycle from CLOB orderbook feeds, and old snapshots are not re-read.',
    },
  };

  return {
    report,
    rawMarkets,
    rawTrades,
    rawPositions,
    marketClassifications,
    tradeClassifications,
    positionClassifications,
  };
}

/**
 * Main entrypoint for Price Mills Migration v2 with value-sniffing
 */
export async function runPriceMillsMigration(
  options: { force?: boolean; dryRun?: boolean } | boolean = false,
  client?: PrismaClient,
): Promise<MigrationV2Summary> {
  const db = client ?? prisma;
  const isForce = typeof options === 'boolean' ? options : !!options.force;
  const isDryRun = typeof options === 'object' && options.dryRun !== undefined ? options.dryRun : false;

  console.log(`--- Starting Price Mills Migration (${MIGRATION_KEY}) [dryRun: ${isDryRun}] ---`);

  // 1. Idempotency Guard via MigrationRecord
  const existingMarker = await db.migrationRecord.findUnique({
    where: { key: MIGRATION_KEY },
  });

  if (existingMarker && !isForce && !isDryRun) {
    console.log(
      `[Guard] Migration "${MIGRATION_KEY}" was already applied at ${existingMarker.appliedAt.toISOString()}. ` +
        `Aborting execution. Pass force=true to override.`,
    );
    return (existingMarker.details as unknown as MigrationV2Summary) || {
      applied: false,
      dryRun: false,
      sniffReport: null as any,
      marketsConverted: 0,
      tradesConverted: 0,
      positionsConverted: 0,
      bookLevelsSkipped: true,
    };
  }

  // 2. Perform value-sniffing scan
  const {
    report,
    rawMarkets,
    rawTrades,
    rawPositions,
    marketClassifications,
    tradeClassifications,
    positionClassifications,
  } = await sniffAllModels(db);

  console.log('\n=== VALUE-SNIFFING SCAN REPORT ===');
  console.log(`Market    (Total: ${report.markets.total}): STILL_CENTS: ${report.markets.stillCents}, ALREADY_MILLS: ${report.markets.alreadyMills}, AMBIGUOUS: ${report.markets.ambiguous}`);
  console.log(`Trade     (Total: ${report.trades.total}): STILL_CENTS: ${report.trades.stillCents}, ALREADY_MILLS: ${report.trades.alreadyMills}, AMBIGUOUS: ${report.trades.ambiguous}`);
  console.log(`Position  (Total: ${report.positions.total}): STILL_CENTS: ${report.positions.stillCents}, ALREADY_MILLS: ${report.positions.alreadyMills}, AMBIGUOUS: ${report.positions.ambiguous}`);
  console.log(`BookLevel: SKIPPED — ${report.bookLevels.reason}`);

  if (report.trades.ambiguousRows.length > 0) {
    console.log('\n[Manual Review Required] Ambiguous Trades:');
    console.log(JSON.stringify(report.trades.ambiguousRows, null, 2));
  }
  if (report.positions.ambiguousRows.length > 0) {
    console.log('\n[Manual Review Required] Ambiguous Positions:');
    console.log(JSON.stringify(report.positions.ambiguousRows, null, 2));
  }

  if (isDryRun) {
    console.log('\n[Dry-Run Mode] No database records were modified.');
    return {
      applied: false,
      dryRun: true,
      sniffReport: report,
      marketsConverted: 0,
      tradesConverted: 0,
      positionsConverted: 0,
      bookLevelsSkipped: true,
    };
  }

  // 3. Execution Mode: Convert ONLY STILL_CENTS
  const marketUpdates: any[] = [];
  for (const m of rawMarkets) {
    const id = m._id?.$oid || String(m._id);
    const cls = marketClassifications.get(id);
    if (cls?.classification === 'STILL_CENTS') {
      const yesCents = m.yesPriceMinor !== undefined ? m.yesPriceMinor : (m.yesPriceMillis ?? Math.round(m.yesPrice * 100));
      const noCents = m.noPriceMinor !== undefined ? m.noPriceMinor : (m.noPriceMillis ?? Math.round(m.noPrice * 100));
      const yesMillis = (m.yesPrice !== undefined && m.yesPrice > 0) ? Math.round(m.yesPrice * 1000) : yesCents * 10;
      const noMillis = (m.noPrice !== undefined && m.noPrice > 0) ? Math.round(m.noPrice * 1000) : noCents * 10;

      marketUpdates.push({
        q: { _id: m._id },
        u: {
          $set: { yesPriceMillis: yesMillis, noPriceMillis: noMillis },
          $unset: { yesPriceMinor: '', noPriceMinor: '' },
        },
      });
    }
  }

  let marketsConverted = 0;
  if (marketUpdates.length > 0) {
    await db.$runCommandRaw({
      update: 'Market',
      updates: marketUpdates,
    });
    marketsConverted = marketUpdates.length;
  }

  const tradeUpdates: any[] = [];
  for (const t of rawTrades) {
    const id = t._id?.$oid || String(t._id);
    const cls = tradeClassifications.get(id);
    if (cls?.classification === 'STILL_CENTS') {
      const priceCents = t.priceMinor !== undefined ? t.priceMinor : (t.priceMillis ?? Math.round(t.price * 100));
      const priceMillis = (t.price !== undefined && t.price > 0) ? Math.round(t.price * 1000) : priceCents * 10;
      const fillVwapCents = t.fillVwapMinor !== undefined ? t.fillVwapMinor : t.fillVwapMillis;
      const fillVwapMillis = (t.fillVwap !== undefined && t.fillVwap > 0)
        ? Math.round(t.fillVwap * 1000)
        : (fillVwapCents !== undefined && fillVwapCents !== null ? fillVwapCents * 10 : priceMillis);

      tradeUpdates.push({
        q: { _id: t._id },
        u: {
          $set: { priceMillis, fillVwapMillis },
          $unset: { priceMinor: '', fillVwapMinor: '' },
        },
      });
    }
  }

  let tradesConverted = 0;
  for (let i = 0; i < tradeUpdates.length; i += 200) {
    const batch = tradeUpdates.slice(i, i + 200);
    await db.$runCommandRaw({
      update: 'Trade',
      updates: batch,
    });
    tradesConverted += batch.length;
  }

  const posUpdates: any[] = [];
  for (const p of rawPositions) {
    const id = p._id?.$oid || String(p._id);
    const cls = positionClassifications.get(id);
    if (cls?.classification === 'STILL_CENTS') {
      const entryCents = p.averageEntryPriceMinor !== undefined ? p.averageEntryPriceMinor : (p.averageEntryPriceMillis ?? Math.round(p.averageEntryPrice * 100));
      const entryMillis = (p.averageEntryPrice !== undefined && p.averageEntryPrice > 0) ? Math.round(p.averageEntryPrice * 1000) : entryCents * 10;
      const currentCents = p.currentPriceMinor !== undefined ? p.currentPriceMinor : (p.currentPriceMillis ?? Math.round(p.currentPrice * 100));
      const currentMillis = (p.currentPrice !== undefined && p.currentPrice > 0) ? Math.round(p.currentPrice * 1000) : currentCents * 10;

      posUpdates.push({
        q: { _id: p._id },
        u: {
          $set: { averageEntryPriceMillis: entryMillis, currentPriceMillis: currentMillis },
          $unset: { averageEntryPriceMinor: '', currentPriceMinor: '' },
        },
      });
    }
  }

  let positionsConverted = 0;
  if (posUpdates.length > 0) {
    await db.$runCommandRaw({
      update: 'Position',
      updates: posUpdates,
    });
    positionsConverted = posUpdates.length;
  }

  // Also migrate MarketSnapshot if any exist with minor fields
  const rawSnapshots = await fetchAllRaw(db, 'MarketSnapshot');
  let snapshotsConverted = 0;
  for (const s of rawSnapshots) {
    if (s.yesPriceMinor !== undefined) {
      await db.$runCommandRaw({
        update: 'MarketSnapshot',
        updates: [
          {
            q: { _id: s._id },
            u: {
              $set: { yesPriceMillis: s.yesPriceMinor * 10, noPriceMillis: s.noPriceMinor * 10 },
              $unset: { yesPriceMinor: '', noPriceMinor: '' },
            },
          },
        ],
      });
      snapshotsConverted++;
    }
  }

  // 4. Record migration completion in MigrationRecord (migration:price-mills:v2)
  const summary: MigrationV2Summary = {
    applied: true,
    dryRun: false,
    sniffReport: report,
    marketsConverted,
    tradesConverted,
    positionsConverted,
    bookLevelsSkipped: true,
  };

  await db.migrationRecord.upsert({
    where: { key: MIGRATION_KEY },
    create: {
      key: MIGRATION_KEY,
      details: summary as any,
    },
    update: {
      appliedAt: new Date(),
      details: summary as any,
    },
  });

  console.log(`\n--- Migration ${MIGRATION_KEY} Completed Successfully ---`);
  console.log(`Converted: ${marketsConverted} Markets, ${tradesConverted} Trades, ${positionsConverted} Positions, ${snapshotsConverted} Snapshots.`);

  // 5. Post-migration Verification: No STILL_CENTS remain
  const postScan = await sniffAllModels(db);
  console.log('\n=== POST-MIGRATION VERIFICATION ===');
  console.log(`Remaining STILL_CENTS: Markets: ${postScan.report.markets.stillCents}, Trades: ${postScan.report.trades.stillCents}, Positions: ${postScan.report.positions.stillCents}`);

  if (postScan.report.markets.stillCents > 0 || postScan.report.trades.stillCents > 0 || postScan.report.positions.stillCents > 0) {
    throw new Error('POST_MIGRATION_CHECK_FAILED: STILL_CENTS records still exist after conversion!');
  }

  // 6. Test computeEdge on a converted market
  const sampleMarket = await db.market.findFirst({
    where: { status: 'ACTIVE' },
  });

  if (sampleMarket) {
    const quantService = new QuantService();
    const simulatedBook = {
      capturedAt: new Date(),
      asks: [{ priceMillis: sampleMarket.yesPriceMillis, sizeMinor: 10000, qty: 100 }],
      bids: [{ priceMillis: Math.max(0, sampleMarket.yesPriceMillis - 20), sizeMinor: 10000, qty: 100 }],
    };

    // Calculate edge assuming model probability of 0.70
    const edge = quantService.computeEdge(0.70, simulatedBook, 'BUY_YES');
    const expectedBuyPrice = sampleMarket.yesPriceMillis / 1000;
    const expectedEdge = Math.round((0.70 - expectedBuyPrice) * 100 * 100) / 100;

    console.log(`[QuantService computeEdge Test] Market: "${sampleMarket.title}"`);
    console.log(`  yesPriceMillis: ${sampleMarket.yesPriceMillis} (${(sampleMarket.yesPriceMillis / 10).toFixed(1)} cents)`);
    console.log(`  Model Probability: 70% | Market Ask: ${(expectedBuyPrice * 100).toFixed(1)}%`);
    console.log(`  Computed Edge: ${edge}% (Expected: ${expectedEdge}%)`);

    if (edge < -100 || edge > 100 || Math.abs(edge - expectedEdge) > 0.01) {
      throw new Error(`COMPUTE_EDGE_CHECK_FAILED: Computed edge ${edge}% is insane or inaccurate!`);
    }
    console.log('  Edge computation verified sane and accurate!');
  }

  return summary;
}

if (require.main === module) {
  const isDryRun = process.argv.includes('--dry-run');
  const force = process.argv.includes('--force');

  runPriceMillsMigration({ dryRun: isDryRun, force })
    .then(() => prisma.$disconnect())
    .catch(async (e) => {
      console.error(e);
      await prisma.$disconnect();
      process.exit(1);
    });
}
