/**
 * ============================================================================
 * ASSERT LEDGER INVARIANTS - VERIFICATION SPECIFICATION & WINDOW SEMANTICS
 * ============================================================================
 *
 * 1. WINDOW SEMANTICS & CUTOFF BEHAVIOR:
 *    - When --since=<ISO> (or --until=<ISO>) is provided:
 *      * [a] Every transaction postings sum to zero: WINDOW-RELATIVE.
 *            Evaluates only transactions created within the window [since, until].
 *      * [b] Every account balance equals sum of its postings: WINDOW-RELATIVE.
 *            Postings are aggregated exclusively from windowed transactions. Active
 *            accounts in the window are evaluated. Cached balance checks for pre-window
 *            entities (users created before `since`) are skipped as their total reflects
 *            all-time history.
 *      * [c] No forbidden negative balances: WINDOW-RELATIVE.
 *            Evaluates the net accumulated balance of windowed postings for active accounts.
 *      * [d] Fill-posting bijection: WINDOW-RELATIVE.
 *            Evaluates executed trades in the window against fill transactions in the window.
 *      * [e] Open position qty matches fills: WINDOW-RELATIVE.
 *            Evaluates positions created in the window against trades executed in the window.
 *      * [f] Portfolio conservation: WINDOW-RELATIVE.
 *            Evaluates net cash change, realized PnL, escrow, and open cost basis within the window.
 *      * [g] Withdrawal state consistency: WINDOW-RELATIVE.
 *            Evaluates withdrawal records created within the window.
 *      * [h] Deposit status consistency: WINDOW-RELATIVE.
 *            Evaluates deposit records created within the window.
 *
 *    - When NO cutoff is provided (All-time mode - default for production genesis):
 *      * ALL CHECKS [a] through [h] ARE ALL-TIME across all historical records from database inception.
 *
 * 2. POST-WIPE CUTOFF DECISION (Item 2.3):
 *    - The --since cutoff was an interim quarantine mechanism to permit continuous CI while legacy
 *      pre-ledger test fixtures existed in historical dev data.
 *    - Following the database wipe/clean genesis, the cutoff is REMOVED from the default
 *      `verify:invariants:live` script. Standard runs evaluate 100% all-time integrity from t=0.
 *    - The --since and --until CLI flags remain supported for ad-hoc debugging and audit forensics.
 * ============================================================================
 */
import {
  PrismaClient,
  LedgerAccountKind,
  LedgerOwnerType,
  LedgerEntryDirection,
  ExecutionMode,
} from '@prisma/client';

export type InvariantViolationCode =
  | 'A_UNBALANCED_TX'
  | 'B_BALANCE_MISMATCH'
  | 'C_NEGATIVE_BALANCE'
  | 'D_FILL_POSTING_MISMATCH'
  | 'E_POSITION_QTY_MISMATCH'
  | 'F_PORTFOLIO_CONSERVATION'
  | 'G_WITHDRAWAL_STATE_INCONSISTENT'
  | 'H_DEPOSIT_STATUS_INCONSISTENT';

export interface InvariantViolation {
  code: InvariantViolationCode;
  message: string;
  details?: Record<string, unknown>;
}

export interface InvariantCheckOptions {
  since?: Date;
  until?: Date;
  userId?: string;
  agentId?: string;
}

export interface InvariantReport {
  passed: boolean;
  checkedAt: string;
  window: { since: string | null; until: string | null };
  counts: {
    transactions: number;
    entries: number;
    accounts: number;
    fills: number;
    fillTransactions: number;
    openPositions: number;
    withdrawals: number;
    deposits: number;
  };
  portfolio: {
    treasuryBalanceMinor: number;
    clientCashBalanceMinor: number;
    feeBalanceMinor: number;
    netCashChangeMinor: number;
    realizedPnlLedgerMinor: number;
    positionsRealizedPnlMinor: number;
    agentEscrowBalanceMinor: number;
    openPositionsCostBasisMinor: number;
  };
  checks: {
    a_txSumZero: boolean;
    b_accountBalancesMatchPostings: boolean;
    c_noForbiddenNegativeBalances: boolean;
    d_fillPostingBijection: boolean;
    e_openPositionQtyMatchesFills: boolean;
    f_portfolioConservation: boolean;
    g_withdrawalStateConsistency: boolean;
    h_depositStatusConsistency: boolean;
  };
  violations: InvariantViolation[];
}

function isNormalDebit(kind: LedgerAccountKind): boolean {
  return kind === LedgerAccountKind.ASSET || kind === LedgerAccountKind.EXPENSE;
}

function isPnlAccount(account: { ownerType: LedgerOwnerType; ownerId: string }): boolean {
  return account.ownerType === LedgerOwnerType.PLATFORM && account.ownerId === 'pnl';
}

function isTreasuryAccount(account: { ownerType: LedgerOwnerType; ownerId: string }): boolean {
  return account.ownerType === LedgerOwnerType.PLATFORM && account.ownerId === 'treasury';
}

function isNegativeBalanceForbidden(account: {
  ownerType: LedgerOwnerType;
  ownerId: string;
}): boolean {
  if (isPnlAccount(account)) return false;
  // Treasury is excluded: real deposits debit treasury (asset account) and credit user liability.
  // The matching debit to treasury represents the platform holding the on-chain crypto asset.
  // When platform holds crypto externally or handles payouts, treasury ledger balance represents
  // the net on-chain position and may be negative or debit-heavy.
  if (isTreasuryAccount(account)) return false;
  return (
    account.ownerType === LedgerOwnerType.USER ||
    account.ownerType === LedgerOwnerType.AGENT ||
    account.ownerType === LedgerOwnerType.FEE ||
    account.ownerType === LedgerOwnerType.WITHDRAWAL_SUSPENSE
  );
}

export async function checkLedgerInvariants(
  prisma: PrismaClient,
  options: InvariantCheckOptions = {},
): Promise<InvariantReport> {
  console.log(
    `[assert-ledger-invariants] Active Window Cutoff: since=${options.since ? options.since.toISOString() : 'ALL (no cutoff)'}, until=${options.until ? options.until.toISOString() : 'ALL (no cutoff)'}`,
  );
  const violations: InvariantViolation[] = [];
  const createdAtFilter: { gte?: Date; lte?: Date } = {};
  if (options.since) createdAtFilter.gte = options.since;
  if (options.until) createdAtFilter.lte = options.until;
  const hasWindow = Object.keys(createdAtFilter).length > 0;

  // Fetch accounts, windowed transactions, all entries (for exact account balances), fills, positions, withdrawals, deposits
  const [accounts, transactions, rawAllEntries, fills, openPositions, allUserPositions, withdrawals, deposits] =
    await Promise.all([
      prisma.ledgerAccount.findMany(),
      prisma.ledgerTransaction.findMany({
        where: hasWindow ? { createdAt: createdAtFilter } : undefined,
        include: { entries: true },
      }),
      hasWindow
        ? Promise.resolve([])
        : prisma.ledgerEntry.findMany({
            select: { accountId: true, direction: true, amountMinor: true },
          }),
      prisma.trade.findMany({
        where: {
          status: 'EXECUTED',
          userId: options.userId ? options.userId : { not: null },
          ...(options.agentId ? { agentId: options.agentId } : {}),
          ...(hasWindow ? { createdAt: createdAtFilter } : {}),
        },
      }),
      prisma.position.findMany({
        where: {
          status: 'OPEN',
          ...(options.userId ? { userId: options.userId } : {}),
          ...(options.agentId ? { agentId: options.agentId } : {}),
          ...(hasWindow ? { createdAt: createdAtFilter } : {}),
        },
      }),
      prisma.position.findMany({
        where: {
          userId: options.userId ? options.userId : { not: null },
          ...(options.agentId ? { agentId: options.agentId } : {}),
          ...(hasWindow ? { createdAt: createdAtFilter } : {}),
        },
        select: { status: true, costMinor: true, realizedPnLMinor: true },
      }),
      prisma.withdrawal.findMany({
        where: hasWindow ? { createdAt: createdAtFilter } : undefined,
      }),
      prisma.deposit.findMany({
        where: hasWindow ? { createdAt: createdAtFilter } : undefined,
      }),
    ]);

  const windowedTxIds = hasWindow ? transactions.map((t) => t.id) : null;
  const allEntries = hasWindow
    ? transactions.flatMap((t) => t.entries)
    : rawAllEntries;

  const accountMap = new Map(accounts.map((a) => [a.id, a]));
  const activeAccountIds = hasWindow
    ? new Set(allEntries.map((e) => e.accountId))
    : new Set(accounts.map((a) => a.id));
  const accountsToCheck = accounts.filter((a) => activeAccountIds.has(a.id));

  // ── (a) Every transaction's postings sum to zero ─────────────────────────
  let aPassed = true;
  let windowedEntryCount = 0;
  for (const tx of transactions) {
    windowedEntryCount += tx.entries.length;
    if (tx.entries.length < 2) {
      aPassed = false;
      violations.push({
        code: 'A_UNBALANCED_TX',
        message: `Transaction ${tx.id} (${tx.idempotencyKey}) has fewer than 2 entries (${tx.entries.length}).`,
        details: { transactionId: tx.id, idempotencyKey: tx.idempotencyKey, entryCount: tx.entries.length },
      });
      continue;
    }
    let signedSum = 0;
    for (const entry of tx.entries) {
      signedSum +=
        entry.direction === LedgerEntryDirection.DEBIT ? entry.amountMinor : -entry.amountMinor;
    }
    if (signedSum !== 0) {
      aPassed = false;
      violations.push({
        code: 'A_UNBALANCED_TX',
        message: `Transaction ${tx.id} (${tx.idempotencyKey}) postings do not sum to zero (delta=${signedSum} cents).`,
        details: { transactionId: tx.id, idempotencyKey: tx.idempotencyKey, signedSum },
      });
    }
  }

  // ── (b) Every account balance equals the sum of its postings ─────────────
  let bPassed = true;
  const rawBalanceByAccount = new Map<string, number>();
  for (const acc of accountsToCheck) {
    rawBalanceByAccount.set(acc.id, 0);
  }
  for (const e of allEntries) {
    const acc = accountMap.get(e.accountId);
    if (!acc) {
      bPassed = false;
      violations.push({
        code: 'B_BALANCE_MISMATCH',
        message: `LedgerEntry references unknown accountId ${e.accountId}.`,
        details: { accountId: e.accountId },
      });
      continue;
    }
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
    accountsToCheck.length > 0
      ? await prisma.ledgerEntry.groupBy({
          by: ['accountId', 'direction'],
          where: {
            accountId: { in: accountsToCheck.map((a) => a.id) },
            ...(hasWindow && windowedTxIds ? { transactionId: { in: windowedTxIds } } : {}),
          },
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

  const userAccounts = accountsToCheck.filter((a) => a.ownerType === LedgerOwnerType.USER);
  const usersById = new Map<
    string,
    { id: string; testBalanceMinor: number; liveBalanceMinor: number; mode: string; createdAt: Date }
  >();
  if (userAccounts.length > 0) {
    const users = await prisma.user.findMany({
      where: { id: { in: userAccounts.map((a) => a.ownerId) } },
      select: { id: true, testBalanceMinor: true, liveBalanceMinor: true, mode: true, createdAt: true },
    });
    for (const u of users) usersById.set(u.id, u);
  }

  for (const acc of accountsToCheck) {
    const debit = aggDebits.get(acc.id) ?? 0;
    const credit = aggCredits.get(acc.id) ?? 0;
    const aggBal = isNormalDebit(acc.kind) ? debit - credit : credit - debit;
    const rawBal = rawBalanceByAccount.get(acc.id) ?? 0;
    if (aggBal !== rawBal) {
      bPassed = false;
      violations.push({
        code: 'B_BALANCE_MISMATCH',
        message: `Account ${acc.ownerType}/${acc.ownerId} (${acc.id}) aggregated balance (${aggBal}) != sum of postings (${rawBal}).`,
        details: { accountId: acc.id, ownerType: acc.ownerType, ownerId: acc.ownerId, aggBal, rawBal },
      });
    }

    if (acc.ownerType === LedgerOwnerType.USER) {
      const user = usersById.get(acc.ownerId);
      const shouldCheckUser =
        !hasWindow || (user && user.createdAt && (!options.since || user.createdAt >= options.since));
      if (shouldCheckUser && user) {
        const cachedBal = user.mode === 'LIVE' ? (user.liveBalanceMinor ?? 0) : user.testBalanceMinor;
        if (cachedBal !== rawBal) {
          bPassed = false;
          violations.push({
            code: 'B_BALANCE_MISMATCH',
            message: `User ${user.id} cached ${user.mode === 'LIVE' ? 'liveBalanceMinor' : 'testBalanceMinor'} (${cachedBal}) != ledger postings sum (${rawBal}).`,
            details: { userId: user.id, cachedBalanceMinor: cachedBal, ledgerBalanceMinor: rawBal },
          });
        }
      }
    }
  }

  // ── (c) No account balance is negative where account type forbids it ─────
  let cPassed = true;
  for (const acc of accountsToCheck) {
    const bal = rawBalanceByAccount.get(acc.id) ?? 0;
    if (isNegativeBalanceForbidden(acc) && bal < 0) {
      cPassed = false;
      violations.push({
        code: 'C_NEGATIVE_BALANCE',
        message: `Account ${acc.ownerType}/${acc.ownerId} (${acc.kind}) has forbidden negative balance: ${bal} cents.`,
        details: { accountId: acc.id, ownerType: acc.ownerType, ownerId: acc.ownerId, kind: acc.kind, balanceMinor: bal },
      });
    }
  }

  // ── (d) Every fill has a matching pair of postings; bijection ────────────
  let dPassed = true;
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
      dPassed = false;
      violations.push({
        code: 'D_FILL_POSTING_MISMATCH',
        message: `Fill/Trade ${fill.id} (action=${fill.action}, fillId=${fill.fillId ?? 'null'}) has ${matches.length} matching ledger transaction(s); expected 1.`,
        details: { tradeId: fill.id, fillId: fill.fillId, matchCount: matches.length },
      });
    } else {
      const tx = matches[0];
      matchedTxIds.add(tx.id);
      if (tx.entries.length < 2) {
        dPassed = false;
        violations.push({
          code: 'D_FILL_POSTING_MISMATCH',
          message: `Fill/Trade ${fill.id} ledger transaction ${tx.id} has ${tx.entries.length} entries; expected >= 2.`,
          details: { tradeId: fill.id, transactionId: tx.id, entryCount: tx.entries.length },
        });
      }
    }
  }

  for (const tx of fillTransactions) {
    if (!matchedTxIds.has(tx.id)) {
      dPassed = false;
      violations.push({
        code: 'D_FILL_POSTING_MISMATCH',
        message: `Ledger transaction ${tx.id} (${tx.refType}, key=${tx.idempotencyKey}, refId=${tx.refId ?? 'null'}) has no matching executed fill/trade.`,
        details: { transactionId: tx.id, refType: tx.refType, refId: tx.refId, idempotencyKey: tx.idempotencyKey },
      });
    }
  }

  // ── (e) Every open position's quantity equals sum of its fills' quantities ─
  let ePassed = true;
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
      ePassed = false;
      violations.push({
        code: 'E_POSITION_QTY_MISMATCH',
        message: `Open position ${pos.id} qtyMilli (${pos.qtyMilli}) != sum of fills (${netQtyMilli}) across ${posFills.length} trade(s).`,
        details: {
          positionId: pos.id,
          positionQtyMilli: pos.qtyMilli,
          fillsNetQtyMilli: netQtyMilli,
          fillCount: posFills.length,
        },
      });
    }
  }

  // ── (f) Portfolio-level cash & realized PnL conservation ─────────────────
  // (1) (clientCash + fee - treasury) == realizedPnlLedger
  // (2) realizedPnlLedger == sum(Position.realizedPnLMinor) across user-backed positions
  // (3) agentEscrowCash == sum(open Position.costMinor) across user-backed open positions
  let treasuryBalanceMinor = 0;
  let userCashBalanceMinor = 0;
  let agentEscrowBalanceMinor = 0;
  let feeBalanceMinor = 0;
  let suspenseBalanceMinor = 0;
  let realizedPnlLedgerMinor = 0;

  for (const acc of accountsToCheck) {
    const bal = rawBalanceByAccount.get(acc.id) ?? 0;
    if (isTreasuryAccount(acc)) {
      treasuryBalanceMinor += bal;
    } else if (isPnlAccount(acc)) {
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

  const positionsRealizedPnlMinor = allUserPositions.reduce(
    (sum, p) => sum + (p.realizedPnLMinor ?? 0),
    0,
  );
  const openPositionsCostBasisMinor = allUserPositions
    .filter((p) => p.status === 'OPEN')
    .reduce((sum, p) => sum + (p.costMinor ?? 0), 0);

  let fPassed = true;
  if (netCashChangeMinor !== realizedPnlLedgerMinor) {
    fPassed = false;
    violations.push({
      code: 'F_PORTFOLIO_CONSERVATION',
      message: `Portfolio cash conservation failed: netCashChange (${netCashChangeMinor} = clientCash ${clientCashBalanceMinor} + fee ${feeBalanceMinor} - treasury ${treasuryBalanceMinor}) != ledger realized PnL (${realizedPnlLedgerMinor}).`,
      details: {
        treasuryBalanceMinor,
        clientCashBalanceMinor,
        feeBalanceMinor,
        netCashChangeMinor,
        realizedPnlLedgerMinor,
      },
    });
  }

  if (realizedPnlLedgerMinor !== positionsRealizedPnlMinor) {
    fPassed = false;
    violations.push({
      code: 'F_PORTFOLIO_CONSERVATION',
      message: `Realized PnL mismatch between ledger (${realizedPnlLedgerMinor}) and Position rows (${positionsRealizedPnlMinor}).`,
      details: { realizedPnlLedgerMinor, positionsRealizedPnlMinor },
    });
  }

  if (agentEscrowBalanceMinor !== openPositionsCostBasisMinor) {
    fPassed = false;
    violations.push({
      code: 'F_PORTFOLIO_CONSERVATION',
      message: `Agent escrow cash (${agentEscrowBalanceMinor}) != sum of open Position costMinor (${openPositionsCostBasisMinor}).`,
      details: { agentEscrowBalanceMinor, openPositionsCostBasisMinor },
    });
  }

  // ── (g) Withdrawal state consistency ─────────────────────────────────────
  let gPassed = true;
  for (const w of withdrawals) {
    if (w.amountMinor !== w.feeMinor + w.netMinor) {
      gPassed = false;
      violations.push({
        code: 'G_WITHDRAWAL_STATE_INCONSISTENT',
        message: `Withdrawal ${w.id} math invalid: amountMinor (${w.amountMinor}) != feeMinor (${w.feeMinor}) + netMinor (${w.netMinor}).`,
        details: { withdrawalId: w.id, amountMinor: w.amountMinor, feeMinor: w.feeMinor, netMinor: w.netMinor },
      });
    }
    if (w.amountMinor <= 0 || w.netMinor < 0 || w.feeMinor < 0) {
      gPassed = false;
      violations.push({
        code: 'G_WITHDRAWAL_STATE_INCONSISTENT',
        message: `Withdrawal ${w.id} has invalid negative or zero components.`,
        details: { withdrawalId: w.id, amountMinor: w.amountMinor, feeMinor: w.feeMinor, netMinor: w.netMinor },
      });
    }
  }

  // ── (h) Deposit status consistency ───────────────────────────────────────
  let hPassed = true;
  for (const d of deposits) {
    if (d.creditedMinor < 0) {
      hPassed = false;
      violations.push({
        code: 'H_DEPOSIT_STATUS_INCONSISTENT',
        message: `Deposit ${d.id} has negative creditedMinor: ${d.creditedMinor}.`,
        details: { depositId: d.id, creditedMinor: d.creditedMinor },
      });
    }
  }

  return {
    passed: violations.length === 0,
    checkedAt: new Date().toISOString(),
    window: {
      since: options.since ? options.since.toISOString() : null,
      until: options.until ? options.until.toISOString() : null,
    },
    counts: {
      transactions: transactions.length,
      entries: windowedEntryCount,
      accounts: accounts.length,
      fills: executedFills.length,
      fillTransactions: fillTransactions.length,
      openPositions: openPositions.length,
      withdrawals: withdrawals.length,
      deposits: deposits.length,
    },
    portfolio: {
      treasuryBalanceMinor,
      clientCashBalanceMinor,
      feeBalanceMinor,
      netCashChangeMinor,
      realizedPnlLedgerMinor,
      positionsRealizedPnlMinor,
      agentEscrowBalanceMinor,
      openPositionsCostBasisMinor,
    },
    checks: {
      a_txSumZero: aPassed,
      b_accountBalancesMatchPostings: bPassed,
      c_noForbiddenNegativeBalances: cPassed,
      d_fillPostingBijection: dPassed,
      e_openPositionQtyMatchesFills: ePassed,
      f_portfolioConservation: fPassed,
      g_withdrawalStateConsistency: gPassed,
      h_depositStatusConsistency: hPassed,
    },
    violations,
  };
}

export function formatInvariantReport(report: InvariantReport): string {
  const status = (ok: boolean) => (ok ? 'PASS' : 'FAIL');
  const p = report.portfolio;
  const lines = [
    `=== LEDGER INVARIANT CHECK: ${report.passed ? 'PASS' : 'FAIL'} ===`,
    ...(report.window.since ? [`[WINDOW CUTOFF ACTIVE: since=${report.window.since}]`] : []),
    `Window: since=${report.window.since ?? 'ALL'}, until=${report.window.until ?? 'ALL'}`,
    `Counts: transactions=${report.counts.transactions}, entries=${report.counts.entries}, accounts=${report.counts.accounts}, fills=${report.counts.fills}, fillTxs=${report.counts.fillTransactions}, openPositions=${report.counts.openPositions}, withdrawals=${report.counts.withdrawals}, deposits=${report.counts.deposits}`,
    `  [a] Every transaction postings sum to zero:                   ${status(report.checks.a_txSumZero)}`,
    `  [b] Every account balance equals sum of its postings:         ${status(report.checks.b_accountBalancesMatchPostings)}`,
    `  [c] No forbidden negative account balances:                   ${status(report.checks.c_noForbiddenNegativeBalances)}`,
    `  [d] Bijection between fills and posting pairs:                ${status(report.checks.d_fillPostingBijection)}`,
    `  [e] Every open position qty equals sum of fills qty:          ${status(report.checks.e_openPositionQtyMatchesFills)}`,
    `  [f] Portfolio conservation (netCash=${p.netCashChangeMinor} == ledgerPnL=${p.realizedPnlLedgerMinor} == posPnL=${p.positionsRealizedPnlMinor}, escrow=${p.agentEscrowBalanceMinor} == openCost=${p.openPositionsCostBasisMinor}): ${status(report.checks.f_portfolioConservation)}`,
    `  [g] Withdrawal state consistency:                             ${status(report.checks.g_withdrawalStateConsistency)}`,
    `  [h] Deposit status consistency:                               ${status(report.checks.h_depositStatusConsistency)}`,
  ];
  if (report.violations.length > 0) {
    lines.push(`Violations (${report.violations.length}):`);
    for (const v of report.violations) {
      lines.push(`  - [${v.code}] ${v.message}`);
    }
  }
  return lines.join('\n');
}

export async function assertLedgerInvariants(
  prisma: PrismaClient,
  options: InvariantCheckOptions = {},
): Promise<InvariantReport> {
  const report = await checkLedgerInvariants(prisma, options);
  if (!report.passed) {
    throw new Error(`Ledger invariant check failed:\n${formatInvariantReport(report)}`);
  }
  return report;
}

/**
 * Seeds a deterministic non-vacuous scenario (buy 100 @ 0.40, sell 50 @ 0.60, mark 50 @ 0.55)
 * for standalone `--seed` verification, returning a teardown function that cleans up cleanly.
 */
async function seedDeterministicScenario(prisma: PrismaClient) {
  const tag = `cli-seed-${Date.now()}`;
  const user = await prisma.user.create({
    data: {
      email: `${tag}@kore.test`,
      name: 'CLI Invariant Seed User',
      plan: 'PREMIUM',
      mode: 'TEST',
      testBalance: 10000,
      testBalanceMinor: 1000000,
      liveBalance: 0,
      liveBalanceMinor: 0,
    },
  });

  const agent = await prisma.agent.create({
    data: {
      name: `CLI Seed Agent ${tag}`,
      slug: tag,
      description: 'Deterministic CLI invariant checker scenario agent',
      ownerId: user.id,
      role: 'TRADING',
      specialty: 'MOMENTUM',
      status: 'PAPER_TRADING',
      executionMode: ExecutionMode.PAPER,
    },
  });

  const market = await prisma.market.create({
    data: {
      title: `CLI Seed Market ${tag}`,
      category: 'Crypto',
      status: 'INACTIVE',
      yesPrice: 0.4,
      yesPriceMillis: 400,
      noPrice: 0.6,
      noPriceMillis: 600,
      volume: 1000000,
      volumeUsd: 1000000,
      liquidity: 500000,
      liquidityUsd: 500000,
      source: 'DeterministicSeed',
      yesTokenId: `${tag}-yes`,
      noTokenId: `${tag}-no`,
    },
  });

  const treasury = await prisma.ledgerAccount.upsert({
    where: {
      ownerType_ownerId_currency: {
        ownerType: LedgerOwnerType.PLATFORM,
        ownerId: 'treasury',
        currency: 'USD',
      },
    },
    update: {},
    create: {
      ownerType: LedgerOwnerType.PLATFORM,
      ownerId: 'treasury',
      currency: 'USD',
      kind: LedgerAccountKind.ASSET,
    },
  });

  const pnl = await prisma.ledgerAccount.upsert({
    where: {
      ownerType_ownerId_currency: {
        ownerType: LedgerOwnerType.PLATFORM,
        ownerId: 'pnl',
        currency: 'USD',
      },
    },
    update: {},
    create: {
      ownerType: LedgerOwnerType.PLATFORM,
      ownerId: 'pnl',
      currency: 'USD',
      kind: LedgerAccountKind.EXPENSE,
    },
  });

  const userCash = await prisma.ledgerAccount.create({
    data: {
      ownerType: LedgerOwnerType.USER,
      ownerId: user.id,
      currency: 'USD',
      kind: LedgerAccountKind.LIABILITY,
    },
  });

  const agentCash = await prisma.ledgerAccount.create({
    data: {
      ownerType: LedgerOwnerType.AGENT,
      ownerId: agent.id,
      currency: 'USD',
      kind: LedgerAccountKind.LIABILITY,
    },
  });

  const createdTxIds: string[] = [];

  // 1. Deposit $10,000.00 (1,000,000 cents)
  const depTx = await prisma.ledgerTransaction.create({
    data: {
      idempotencyKey: `deposit:${tag}`,
      currency: 'USD',
      refType: 'DEPOSIT',
      refId: user.id,
      entries: {
        create: [
          { accountId: treasury.id, direction: LedgerEntryDirection.DEBIT, amountMinor: 1000000 },
          { accountId: userCash.id, direction: LedgerEntryDirection.CREDIT, amountMinor: 1000000 },
        ],
      },
    },
  });
  createdTxIds.push(depTx.id);

  // 2. Buy 100 @ 0.40 (4,000 cents) -> Sell 50 @ 0.60 (3,000 cents, basis 2,000, realized PnL +1,000) -> Mark 50 @ 0.55 (unrealized +750)
  await prisma.$transaction(async (tx) => {
    const pos = await tx.position.create({
      data: {
        agentId: agent.id,
        marketId: market.id,
        userId: user.id,
        outcome: 'YES',
        qtyMilli: 100000,
        costMinor: 4000,
        size: 40,
        sizeMinor: 4000,
        averageEntryPrice: 0.4,
        averageEntryPriceMillis: 400,
        currentPrice: 0.4,
        currentPriceMillis: 400,
        unrealizedPnL: 0,
        unrealizedPnLMinor: 0,
        realizedPnL: 0,
        realizedPnLMinor: 0,
        status: 'OPEN',
      },
    });

    const buyTrade = await tx.trade.create({
      data: {
        agentId: agent.id,
        marketId: market.id,
        userId: user.id,
        positionId: pos.id,
        fillId: `${tag}-buy-100`,
        action: 'BUY_YES',
        size: 40,
        sizeMinor: 4000,
        filledNotionalMinor: 4000,
        price: 0.4,
        priceMillis: 400,
        pnl: 0,
        pnlMinor: 0,
        filledQtyMilli: 100000,
        fillVwapMillis: 400,
        feeMinor: 0,
        slippageMinor: 0,
        partial: false,
        status: 'EXECUTED',
        executionMode: ExecutionMode.PAPER,
      },
    });

    const buyTx = await tx.ledgerTransaction.create({
      data: {
        idempotencyKey: `fill:${tag}-buy-100`,
        currency: 'USD',
        refType: 'TRADE_FILL',
        refId: buyTrade.id,
        entries: {
          create: [
            { accountId: userCash.id, direction: LedgerEntryDirection.DEBIT, amountMinor: 4000 },
            { accountId: agentCash.id, direction: LedgerEntryDirection.CREDIT, amountMinor: 4000 },
          ],
        },
      },
    });
    createdTxIds.push(buyTx.id);

    const sellTrade = await tx.trade.create({
      data: {
        agentId: agent.id,
        marketId: market.id,
        userId: user.id,
        positionId: pos.id,
        fillId: `${tag}-sell-50`,
        action: 'SELL_YES',
        size: 30,
        sizeMinor: 3000,
        filledNotionalMinor: 3000,
        price: 0.6,
        priceMillis: 600,
        pnl: 10,
        pnlMinor: 1000,
        filledQtyMilli: 50000,
        fillVwapMillis: 600,
        feeMinor: 0,
        slippageMinor: 0,
        partial: true,
        status: 'EXECUTED',
        executionMode: ExecutionMode.PAPER,
      },
    });

    const sellTx = await tx.ledgerTransaction.create({
      data: {
        idempotencyKey: `close:${tag}-sell-50`,
        currency: 'USD',
        refType: 'POSITION_CLOSE',
        refId: sellTrade.id,
        entries: {
          create: [
            { accountId: agentCash.id, direction: LedgerEntryDirection.DEBIT, amountMinor: 2000 },
            { accountId: pnl.id, direction: LedgerEntryDirection.DEBIT, amountMinor: 1000 },
            { accountId: userCash.id, direction: LedgerEntryDirection.CREDIT, amountMinor: 3000 },
          ],
        },
      },
    });
    createdTxIds.push(sellTx.id);

    // Update position to remaining 50 @ 0.40 marked at 0.55 (realized=$10.00, unrealized=$7.50)
    await tx.position.update({
      where: { id: pos.id },
      data: {
        qtyMilli: 50000,
        costMinor: 2000,
        size: 20,
        sizeMinor: 2000,
        averageEntryPrice: 0.4,
        averageEntryPriceMillis: 400,
        currentPrice: 0.55,
        currentPriceMillis: 550,
        realizedPnL: 10,
        realizedPnLMinor: 1000,
        unrealizedPnL: 7.5,
        unrealizedPnLMinor: 750,
        status: 'OPEN',
      },
    });

    // Update user cached balance atomically: 1,000,000 - 4,000 + 3,000 = 999,000
    await tx.user.update({
      where: { id: user.id },
      data: { testBalanceMinor: 999000, testBalance: 9990 },
    });
  });

  const cleanup = async () => {
    await prisma.ledgerEntry.deleteMany({ where: { transactionId: { in: createdTxIds } } });
    await prisma.ledgerTransaction.deleteMany({ where: { id: { in: createdTxIds } } });
    await prisma.ledgerAccount.deleteMany({ where: { id: { in: [userCash.id, agentCash.id] } } });
    await prisma.trade.deleteMany({ where: { agentId: agent.id } });
    await prisma.position.deleteMany({ where: { agentId: agent.id } });
    await prisma.agent.deleteMany({ where: { id: agent.id } });
    await prisma.market.deleteMany({ where: { id: market.id } });
    await prisma.user.deleteMany({ where: { id: user.id } });
  };

  return { cleanup };
}

const SUITE_LOCK_KEY = 'e2e:suite:lock';
const CLI_LOCK_TTL_SECONDS = 120;

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err: any) {
    if (err?.code === 'EPERM') return true;
    return false;
  }
}

function readDatabaseUrlFromEnvFile(filePath: string): string | undefined {
  const fs = require('fs');
  const content = fs.readFileSync(filePath, 'utf-8');
  const match = content.match(/^DATABASE_URL=["']?([^"'\r\n]+)["']?/m);
  return match?.[1];
}

// Standalone CLI execution:
// npx ts-node scripts/assert-ledger-invariants.ts [--db=memory|local|atlas|live|<url>] [--seed] [--since ISO] [--until ISO]
//   --db=memory (default with --seed) Spin up isolated in-memory Mongo replica set
//   --db=local  Connect to local compose Mongo (koremarkets_e2e)
//   --db=live   Connect to live/atlas Mongo (DATABASE_URL from backend/.env)
//   --db=atlas  Explicitly connect to Atlas DATABASE_URL from backend/.env
//   --db=<url>  Connect directly to custom MongoDB connection string
//   --seed      Acquire e2e:suite:lock (TTL 120s), seed buy/sell/mark scenario, verify, clean up
if (typeof require !== 'undefined' && require.main === module) {
  (async () => {
    const args = process.argv.slice(2);
    const hasSeed = args.includes('--seed');
    const getArg = (flag: string): string | undefined => {
      const eqArg = args.find((a) => a.startsWith(`${flag}=`));
      if (eqArg) return eqArg.slice(flag.length + 1);
      const idx = args.indexOf(flag);
      return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : undefined;
    };
    const sinceArg = getArg('--since');
    const untilArg = getArg('--until');
    const rawDbArg = getArg('--db');
    let dbTarget = (rawDbArg ?? (hasSeed ? 'memory' : 'local')).toLowerCase();
    const isCustomUrl = rawDbArg ? (rawDbArg.startsWith('mongodb://') || rawDbArg.startsWith('mongodb+srv://')) : false;

    if (!isCustomUrl && dbTarget !== 'local' && dbTarget !== 'atlas' && dbTarget !== 'live' && dbTarget !== 'memory') {
      console.error(
        `[assert-ledger-invariants] Invalid --db value "${rawDbArg}". Usage: npx ts-node scripts/assert-ledger-invariants.ts [--db=memory|local|atlas|live|<url>] [--seed] [--since ISO] [--until ISO]`,
      );
      process.exit(1);
    }

    const path = require('path');
    let dbUrl: string | undefined;
    let memoryReplSet: any = null;

    if (isCustomUrl) {
      dbUrl = rawDbArg;
    } else if (dbTarget === 'memory') {
      try {
        const { MongoMemoryReplSet } = require('mongodb-memory-server');
        memoryReplSet = await MongoMemoryReplSet.create({
          replSet: { count: 1, name: 'rs0' },
        });
        const baseUri = memoryReplSet.getUri();
        const [hostPart, queryPart] = baseUri.split('?');
        const cleanHost = hostPart.endsWith('/') ? hostPart : `${hostPart}/`;
        dbUrl = `${cleanHost}koremarkets_invariants?${queryPart || 'replicaSet=rs0'}`;
      } catch (err: any) {
        console.error('[assert-ledger-invariants] Failed to initialize MongoMemoryReplSet:', err);
        process.exit(1);
      }
    } else if (dbTarget === 'local') {
      try {
        dbUrl = readDatabaseUrlFromEnvFile(path.resolve(__dirname, '../../.env'));
      } catch {
        // Fallback to local compose default if root .env is absent
      }
      dbUrl =
        dbUrl ||
        'mongodb://127.0.0.1:27017/koremarkets_e2e?replicaSet=rs0&directConnection=true';
    } else {
      try {
        dbUrl = readDatabaseUrlFromEnvFile(path.resolve(__dirname, '../.env'));
      } catch {
        dbUrl = process.env.DATABASE_URL;
      }
      if (!dbUrl) {
        console.error('[assert-ledger-invariants] --db=live requested but no DATABASE_URL found in backend/.env');
        process.exit(1);
      }
    }

    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    let cleanup: (() => Promise<void>) | null = null;
    let redis: any = null;
    let acquiredLock = false;
    const myHolder = `pid:${process.pid}`;
    let exitCode = 0;

    try {
      const since = hasSeed ? new Date() : sinceArg ? new Date(sinceArg) : undefined;
      if (since) {
        console.log(`[assert-ledger-invariants] Active Window Cutoff: since=${since.toISOString()}`);
      }

      if (hasSeed) {
        const Redis = require('ioredis');
        try {
          redis = new Redis(process.env.REDIS_URL || 'redis://127.0.0.1:6379', {
            maxRetriesPerRequest: 1,
            enableOfflineQueue: false,
            retryStrategy: () => null,
            connectTimeout: 2000,
          });
          redis.on('error', () => {});
          let acquired = await redis.set(SUITE_LOCK_KEY, myHolder, 'EX', CLI_LOCK_TTL_SECONDS, 'NX');
          if (!acquired) {
            const holder = await redis.get(SUITE_LOCK_KEY);
            const ttl = await redis.ttl(SUITE_LOCK_KEY);
            const pidMatch = holder?.match(/^pid:(\d+)$/);
            const holderPid = pidMatch ? Number(pidMatch[1]) : NaN;
            if (holder && Number.isInteger(holderPid) && !isPidAlive(holderPid)) {
              const stealScript = `
                if redis.call("GET", KEYS[1]) == ARGV[1] then
                  redis.call("SET", KEYS[1], ARGV[2], "EX", tonumber(ARGV[3]))
                  return 1
                end
                return 0
              `;
              const stolen = await redis.eval(
                stealScript,
                1,
                SUITE_LOCK_KEY,
                holder,
                myHolder,
                String(CLI_LOCK_TTL_SECONDS),
              );
              if (stolen === 1) {
                console.warn(
                  `[assert-ledger-invariants] Stale lock detected (dead holder ${holder}, TTL ${ttl}s). Stole ${SUITE_LOCK_KEY} for ${myHolder} (TTL ${CLI_LOCK_TTL_SECONDS}s).`,
                );
                acquired = 'OK';
              }
            }
          }
          if (!acquired) {
            const holder = await redis.get(SUITE_LOCK_KEY);
            const ttl = await redis.ttl(SUITE_LOCK_KEY);
            console.error(
              `CONCURRENT_E2E_BLOCKED: Cannot run --seed while ${SUITE_LOCK_KEY} is held by ${holder} (TTL: ${ttl}s). Aborting cleanly without writing to koremarkets_e2e.`,
            );
            exitCode = 1;
          } else {
            acquiredLock = true;
          }
        } catch (err: any) {
          console.warn(`[assert-ledger-invariants] Note: Redis suite lock unavailable (${err?.message || 'offline'}). Proceeding with seed...`);
        }

        if (exitCode === 0) {
          const seeded = await seedDeterministicScenario(prisma);
          cleanup = seeded.cleanup;
        }
      }

      if (exitCode === 0) {
        const report = await checkLedgerInvariants(prisma, {
          since: dbTarget === 'memory' ? undefined : since,
          until: untilArg ? new Date(untilArg) : undefined,
        });
        console.log(formatInvariantReport(report));
        if (hasSeed && (report.counts.fills <= 0 || report.counts.entries <= 0)) {
          console.error('[assert-ledger-invariants] --seed check was vacuous (fills or entries == 0).');
          exitCode = 1;
        } else {
          exitCode = report.passed ? 0 : 1;
        }
      }
    } finally {
      if (cleanup) {
        await cleanup().catch((e) => console.error('[assert-ledger-invariants] Cleanup error:', e));
      }
      if (acquiredLock && redis) {
        try {
          const holder = await redis.get(SUITE_LOCK_KEY);
          if (holder === myHolder) {
            await redis.del(SUITE_LOCK_KEY);
          }
        } catch (e) {
          console.error('[assert-ledger-invariants] Error releasing e2e:suite:lock:', e);
        }
      }
      if (redis) {
        await redis.quit().catch(() => {});
      }
      await prisma.$disconnect();
      if (memoryReplSet) {
        await memoryReplSet.stop().catch(() => {});
      }
    }
    process.exit(exitCode);
  })().catch((err) => {
    console.error('[assert-ledger-invariants] Fatal error:', err);
    process.exit(1);
  });
}
