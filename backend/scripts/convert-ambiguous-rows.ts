import { PrismaClient } from '@prisma/client';
import * as fs from 'fs';
import * as path from 'path';

// Load .env
try {
  const envPath = path.resolve(__dirname, '../.env');
  if (fs.existsSync(envPath)) {
    const lines = fs.readFileSync(envPath, 'utf-8').split('\n');
    for (const line of lines) {
      const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
      if (match && !process.env[match[1]]) {
        process.env[match[1]] = match[2].trim().replace(/^['"]|['"]$/g, '');
      }
    }
  }
} catch (e) {
  // ignore
}

const prisma = new PrismaClient();

async function convertAmbiguousRows() {
  console.log('--- Converting 6 Ambiguous Rows ---');

  // 1. Position 6aeb03e9c764a02dc2421f57 (CLOSED, 100 contracts bought at $0.65, sold at $0.80)
  await prisma.$runCommandRaw({
    update: 'Position',
    updates: [
      {
        q: { _id: { $oid: '6aeb03e9c764a02dc2421f57' } },
        u: {
          $set: {
            averageEntryPrice: 0.65,
            averageEntryPriceMillis: 650,
            currentPrice: 0.80,
            currentPriceMillis: 800,
          },
          $unset: { averageEntryPriceMinor: '', currentPriceMinor: '' },
        },
      },
    ],
  });
  console.log('Converted Position 6aeb03e9c764a02dc2421f57: entry=650 mills ($0.65), current=800 mills ($0.80)');

  // 2. Position 6aeb03fac764a02dc2421f60 (OPEN, 100 contracts bought at $0.65)
  await prisma.$runCommandRaw({
    update: 'Position',
    updates: [
      {
        q: { _id: { $oid: '6aeb03fac764a02dc2421f60' } },
        u: {
          $set: {
            averageEntryPrice: 0.65,
            averageEntryPriceMillis: 650,
            currentPrice: 0.65,
            currentPriceMillis: 650,
          },
          $unset: { averageEntryPriceMinor: '', currentPriceMinor: '' },
        },
      },
    ],
  });
  console.log('Converted Position 6aeb03fac764a02dc2421f60: entry=650 mills ($0.65), current=650 mills ($0.65)');

  // 3. Four Trades with priceMinor: 80 (SELL_YES, 100 contracts at $0.80)
  const tradeIds = [
    '6ae9ddf2eb56c08c89d2f136',
    '6aeafefe298c83ba05186aee',
    '6aeaff9107a55dcecc0953c0',
    '6aeb03f1c764a02dc2421f5c',
  ];

  for (const tid of tradeIds) {
    await prisma.$runCommandRaw({
      update: 'Trade',
      updates: [
        {
          q: { _id: { $oid: tid } },
          u: {
            $set: {
              price: 0.80,
              priceMillis: 800,
              fillVwap: 0.80,
              fillVwapMillis: 800,
            },
            $unset: { priceMinor: '', fillVwapMinor: '' },
          },
        },
      ],
    });
    console.log(`Converted Trade ${tid}: price=800 mills ($0.80), fillVwap=800 mills ($0.80)`);
  }

  console.log('--- All 6 Ambiguous Rows Successfully Converted ---');
}

convertAmbiguousRows()
  .then(() => prisma.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });

