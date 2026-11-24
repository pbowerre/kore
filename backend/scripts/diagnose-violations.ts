import { PrismaClient, LedgerAccountKind, LedgerOwnerType, LedgerEntryDirection } from '@prisma/client';
import * as fs from 'fs';
import * as path from 'path';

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
    datasources: {
      db: {
        url: dbUrl,
      },
    },
  });

  const [accounts, transactions, allEntries, fills, openPositions, allUserPositions] =
    await Promise.all([
      prisma.ledgerAccount.findMany(),
      prisma.ledgerTransaction.findMany({
        include: { entries: true },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.ledgerEntry.findMany({
        select: { id: true, accountId: true, direction: true, amountMinor: true },
      }),
      prisma.trade.findMany({
        where: {
          status: 'EXECUTED',
          userId: { not: null },
        },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.position.findMany({
        where: { status: 'OPEN' },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.position.findMany({
        where: { userId: { not: null } },
        orderBy: { createdAt: 'asc' },
      }),
    ]);

  const accountMap = new Map(accounts.map((a) => [a.id, a]));

  interface DumpRow {
    check: string;
    targetId: string;
    targetType: string;
    createdAt: string;
    expected: string | number;
    actual: string | number;
    delta: string | number;
    notes: string;
  }

  const dump: DumpRow[] = [];

  // Check [a]
  for (const tx of transactions) {
    if (tx.entries.length < 2) {
      dump.push({
        check: '[a] A_UNBALANCED_TX',
        targetId: tx.id,
        targetType: `Transaction (${tx.idempotencyKey})`,
        createdAt: tx.createdAt.toISOString(),
        expected: '>= 2 entries',
        actual: `${tx.entries.length} entries`,
        delta: tx.entries.length - 2,
        notes: `refType=${tx.refType}, refId=${tx.refId}`,
      });
      continue;
    }
    let signedSum = 0;
    for (const entry of tx.entries) {
      signedSum +=
        entry.direction === LedgerEntryDirection.DEBIT ? entry.amountMinor : -entry.amountMinor;
    }
    if (signedSum !== 0) {
      dump.push({
        check: '[a] A_UNBALANCED_TX',
        targetId: tx.id,
        targetType: `Transaction (${tx.idempotencyKey})`,
        createdAt: tx.createdAt.toISOString(),
        expected: 0,
        actual: signedSum,
        delta: signedSum,
        notes: `refType=${tx.refType}, refId=${tx.refId}`,
      });
    }
  }

  // Check [b]
  function isNormalDebit(kind: LedgerAccountKind): boolean {
    return kind === LedgerAccountKind.ASSET || kind === LedgerAccountKind.EXPENSE;
  }
  const rawBalanceByAccount = new Map<string, number>();
  for (const acc of accounts) rawBalanceByAccount.set(acc.id, 0);
  for (const e of allEntries) {
    const acc = accountMap.get(e.accountId);
    if (!acc) continue;
    const prev = rawBalanceByAccount.get(acc.id) ?? 0;
    const isDebit = e.direction === LedgerEntryDirection.DEBIT;
    const delta = isNormalDebit(acc.kind)
      ? isDebit
        ? e.amountMinor
        : -e.amountMinor
      : isDebit
        ? -e.amountMinor
        : e.amountMinor;
    rawBalanceByAccount.set(acc.id, prev + delta);
  }

  const grouped =
    accounts.length > 0
      ? await prisma.ledgerEntry.groupBy({
          by: ['accountId', 'direction'],
          where: { accountId: { in: accounts.map((a) => a.id) } },
          _sum: { amountMinor: true },
        })
      : [];

  const aggDebits = new Map<string, number>();
  const aggCredits = new Map<string, number>();
  for (const g of grouped) {
    if (g.direction === LedgerEntryDirection.DEBIT) {
      aggDebits.set(g.accountId, g._sum.amountMinor ?? 0);
    } else {
      aggCredits.set(g.accountId, g._sum.amountMinor ?? 0);
    }
  }

  const userAccounts = accounts.filter((a) => a.ownerType === LedgerOwnerType.USER);
  const users = await prisma.user.findMany({
    where: { id: { in: userAccounts.map((a) => a.ownerId) } },
  });
  const usersById = new Map(users.map((u) => [u.id, u]));

  for (const acc of accounts) {
    const debit = aggDebits.get(acc.id) ?? 0;
    const credit = aggCredits.get(acc.id) ?? 0;
    const aggBal = isNormalDebit(acc.kind) ? debit - credit : credit - debit;
    const rawBal = rawBalanceByAccount.get(acc.id) ?? 0;
    if (aggBal !== rawBal) {
      dump.push({
        check: '[b] B_BALANCE_MISMATCH (agg vs postings)',
        targetId: acc.id,
        targetType: `Account ${acc.ownerType}/${acc.ownerId}`,
        createdAt: (acc as any).createdAt?.toISOString?.() ?? 'UNKNOWN',
        expected: rawBal,
        actual: aggBal,
        delta: aggBal - rawBal,
        notes: `kind=${acc.kind}`,
      });
    }

    if (acc.ownerType === LedgerOwnerType.USER) {
      const user = usersById.get(acc.ownerId);
      if (user && user.testBalanceMinor !== rawBal) {
        dump.push({
          check: '[b] B_BALANCE_MISMATCH (User cached testBalanceMinor)',
          targetId: user.id,
          targetType: `User (Account ${acc.id})`,
          createdAt: user.createdAt.toISOString(),
          expected: rawBal,
          actual: user.testBalanceMinor,
          delta: user.testBalanceMinor - rawBal,
          notes: `mode=${user.mode}, liveBalanceMinor=${user.liveBalanceMinor}`,
        });
      }
    }
  }

  // Check [d]
  const executedFills = fills.filter((f) => f.filledNotionalMinor > 0);
  const fillTransactions = transactions.filter(
    (t) => t.refType === 'TRADE_FILL' || t.refType === 'POSITION_CLOSE',
  );
  const matchedTxIds = new Set<string>();
  for (const fill of executedFills) {
    const matches = fillTransactions.filter((tx) => {
      if (tx.refId === fill.id) return true;
      if (fill.fillId) {
        if (
          tx.refId === fill.fillId ||
          tx.idempotencyKey === `fill:${fill.fillId}` ||
          tx.idempotencyKey === `close:${fill.fillId}`
        ) {
          return true;
        }
      }
      return false;
    });
    if (matches.length !== 1) {
      dump.push({
        check: '[d] D_FILL_POSTING_MISMATCH',
        targetId: fill.id,
        targetType: `Fill/Trade (${fill.action})`,
        createdAt: fill.createdAt.toISOString(),
        expected: 1,
        actual: matches.length,
        delta: matches.length - 1,
        notes: `fillId=${fill.fillId}, notional=${fill.filledNotionalMinor}, notionalMills=${(fill as any).filledNotionalMills}`,
      });
    } else {
      const tx = matches[0];
      matchedTxIds.add(tx.id);
    }
  }

  for (const tx of fillTransactions) {
    if (!matchedTxIds.has(tx.id)) {
      dump.push({
        check: '[d] D_FILL_POSTING_MISMATCH (Orphan Tx)',
        targetId: tx.id,
        targetType: `LedgerTransaction (${tx.refType})`,
        createdAt: tx.createdAt.toISOString(),
        expected: '1 matching fill/trade',
        actual: '0 matches',
        delta: -1,
        notes: `key=${tx.idempotencyKey}, refId=${tx.refId}`,
      });
    }
  }

  // Check [e]
  for (const pos of openPositions) {
    let posFills = await prisma.trade.findMany({
      where: { status: 'EXECUTED', positionId: pos.id },
    });
    if (posFills.length === 0) {
      const outcomeActions =
        pos.outcome === 'YES' ? ['BUY_YES', 'SELL_YES'] : ['BUY_NO', 'SELL_NO'];
      posFills = await prisma.trade.findMany({
        where: {
          status: 'EXECUTED',
          agentId: pos.agentId,
          marketId: pos.marketId,
          action: { in: outcomeActions },
          ...(pos.userId ? { userId: pos.userId } : { userId: null }),
        },
      });
    }

    const netQtyMilli = posFills.reduce((sum, t) => {
      const qty = t.filledQtyMilli ?? 0;
      const isBuy = t.action.startsWith('BUY_');
      return sum + (isBuy ? qty : -qty);
    }, 0);

    if (pos.qtyMilli !== netQtyMilli) {
      dump.push({
        check: '[e] E_POSITION_QTY_MISMATCH',
        targetId: pos.id,
        targetType: `Open Position (${pos.outcome})`,
        createdAt: pos.createdAt.toISOString(),
        expected: netQtyMilli,
        actual: pos.qtyMilli,
        delta: pos.qtyMilli - netQtyMilli,
        notes: `costMinor=${pos.costMinor}, fillCount=${posFills.length}, priceAvgMills=${(pos as any).priceAvgMills}`,
      });
    }
  }

  // Check [f]
  let treasuryBalanceMinor = 0;
  let userCashBalanceMinor = 0;
  let agentEscrowBalanceMinor = 0;
  let feeBalanceMinor = 0;
  let suspenseBalanceMinor = 0;
  let realizedPnlLedgerMinor = 0;

  for (const acc of accounts) {
    const bal = rawBalanceByAccount.get(acc.id) ?? 0;
    if (acc.ownerType === LedgerOwnerType.PLATFORM && acc.ownerId === 'treasury') {
      treasuryBalanceMinor += bal;
    } else if (acc.ownerType === LedgerOwnerType.PLATFORM && acc.ownerId === 'pnl') {
      realizedPnlLedgerMinor += bal;
    } else if (acc.ownerType === LedgerOwnerType.USER) {
      userCashBalanceMinor += bal;
    } else if (acc.ownerType === LedgerOwnerType.AGENT) {
      agentEscrowBalanceMinor += bal;
    } else if (acc.ownerType === LedgerOwnerType.FEE) {
      feeBalanceMinor += bal;
    } else if (acc.ownerType === LedgerOwnerType.WITHDRAWAL_SUSPENSE) {
      suspenseBalanceMinor += bal;
    }
  }

  const clientCashBalanceMinor = userCashBalanceMinor + agentEscrowBalanceMinor + suspenseBalanceMinor;
  const netCashChangeMinor = clientCashBalanceMinor + feeBalanceMinor - treasuryBalanceMinor;
  const positionsRealizedPnlMinor = allUserPositions.reduce((sum, p) => sum + (p.realizedPnLMinor ?? 0), 0);
  const openPositionsCostBasisMinor = allUserPositions
    .filter((p) => p.status === 'OPEN')
    .reduce((sum, p) => sum + (p.costMinor ?? 0), 0);

  if (netCashChangeMinor !== realizedPnlLedgerMinor) {
    dump.push({
      check: '[f] F_PORTFOLIO_CONSERVATION (Cash vs Realized PnL)',
      targetId: 'PORTFOLIO_CASH',
      targetType: 'Portfolio Aggregation',
      createdAt: new Date().toISOString(),
      expected: realizedPnlLedgerMinor,
      actual: netCashChangeMinor,
      delta: netCashChangeMinor - realizedPnlLedgerMinor,
      notes: `clientCash=${clientCashBalanceMinor}, fee=${feeBalanceMinor}, treasury=${treasuryBalanceMinor}`,
    });
  }
  if (realizedPnlLedgerMinor !== positionsRealizedPnlMinor) {
    dump.push({
      check: '[f] F_PORTFOLIO_CONSERVATION (Ledger PnL vs Positions PnL)',
      targetId: 'REALIZED_PNL',
      targetType: 'Portfolio Aggregation',
      createdAt: new Date().toISOString(),
      expected: positionsRealizedPnlMinor,
      actual: realizedPnlLedgerMinor,
      delta: realizedPnlLedgerMinor - positionsRealizedPnlMinor,
      notes: `ledgerPnl=${realizedPnlLedgerMinor}, posPnl=${positionsRealizedPnlMinor}`,
    });
  }
  if (agentEscrowBalanceMinor !== openPositionsCostBasisMinor) {
    dump.push({
      check: '[f] F_PORTFOLIO_CONSERVATION (Agent Escrow vs Open Cost Basis)',
      targetId: 'AGENT_ESCROW',
      targetType: 'Portfolio Aggregation',
      createdAt: new Date().toISOString(),
      expected: openPositionsCostBasisMinor,
      actual: agentEscrowBalanceMinor,
      delta: agentEscrowBalanceMinor - openPositionsCostBasisMinor,
      notes: `agentEscrow=${agentEscrowBalanceMinor}, openCost=${openPositionsCostBasisMinor}`,
    });
  }

  // Generate Markdown table
  let md = `# Invariant Violations Dump (${dump.length} total violations)\n\n`;
  md += `Generated at: ${new Date().toISOString()}\n\n`;
  md += `| Check | Target ID | Target Type | CreatedAt | Expected | Actual | Delta | Notes |\n`;
  md += `| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |\n`;
  for (const r of dump) {
    md += `| ${r.check} | \`${r.targetId}\` | ${r.targetType} | ${r.createdAt} | ${r.expected} | ${r.actual} | ${r.delta} | ${r.notes} |\n`;
  }

  // Bucket analysis
  md += `\n\n## Timeline & Cutoff Analysis\n\n`;
  const dates = dump.map((d) => d.createdAt).filter((d) => d !== 'UNKNOWN').sort();
  md += `- **First violation timestamp:** ${dates[0]}\n`;
  md += `- **Last violation timestamp:** ${dates[dates.length - 1]}\n\n`;

  // Find all transactions sorted by createdAt and check if any clean tx exists before first violation
  const firstViolationDate = new Date(dates[0]);
  const txBefore = transactions.filter((t) => t.createdAt < firstViolationDate);
  const cleanTxBefore = txBefore.filter((t) => {
    if (t.entries.length < 2) return false;
    let s = 0;
    for (const e of t.entries) s += e.direction === 'DEBIT' ? e.amountMinor : -e.amountMinor;
    return s === 0;
  });

  md += `- **Total transactions before first violation:** ${txBefore.length}\n`;
  if (cleanTxBefore.length > 0) {
    const lastClean = cleanTxBefore[cleanTxBefore.length - 1];
    md += `- **Last clean transaction before first violation:** ID \`${lastClean.id}\` at ${lastClean.createdAt.toISOString()} (${lastClean.idempotencyKey})\n`;
  } else {
    md += `- **Last clean transaction before first violation:** None (violations start from the earliest seed records).\n`;
  }

  // Write outputs
  const outPath1 = path.join(process.cwd(), 'scratch', 'invariant-violations.md');
  const outDir1 = path.dirname(outPath1);
  if (!fs.existsSync(outDir1)) fs.mkdirSync(outDir1, { recursive: true });
  fs.writeFileSync(outPath1, md);

  const brainScratch = 'C:\\Users\\HP\\.gemini\\antigravity\\brain\\9f074820-6124-4f24-b630-139ec55e7ffc\\scratch';
  if (!fs.existsSync(brainScratch)) fs.mkdirSync(brainScratch, { recursive: true });
  fs.writeFileSync(path.join(brainScratch, 'invariant-violations.md'), md);

  console.log(`Wrote ${dump.length} violation records to scratch/invariant-violations.md`);
  console.log(`Earliest violation: ${dates[0]}, Latest: ${dates[dates.length - 1]}`);
  console.log(`Clean txs before first violation: ${cleanTxBefore.length}`);
  if (cleanTxBefore.length > 0) {
    console.log(`Last clean tx: ${cleanTxBefore[cleanTxBefore.length - 1].createdAt.toISOString()} (${cleanTxBefore[cleanTxBefore.length - 1].id})`);
  }

  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
