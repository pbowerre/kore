import { Injectable, OnModuleInit, BadRequestException, NotFoundException, Logger, Optional } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { MetricsService } from '../common/metrics.service';
import {
  LedgerAccount,
  LedgerTransaction,
  LedgerEntry,
  LedgerOwnerType,
  LedgerAccountKind,
  LedgerEntryDirection,
  Prisma,
  Withdrawal,
  WithdrawalStatus,
} from '@prisma/client';

export interface PostEntryDto {
  accountId: string;
  direction: 'DEBIT' | 'CREDIT';
  amountMinor: number;
}

export interface PostTransactionDto {
  idempotencyKey: string;
  entries: PostEntryDto[];
  currency?: string;
  refType?: string;
  refId?: string;
  cacheUpdater?: (tx: Prisma.TransactionClient) => Promise<void>;
  tx?: Prisma.TransactionClient;
}

export interface ReconcileMismatch {
  userId: string;
  accountId: string;
  cachedBalanceMinor: number;
  ledgerBalanceMinor: number;
  deltaMinor: number;
  type?: 'USER_CACHE' | 'USER_LIVE_CACHE' | 'WALLET_MIRROR';
}

export interface PositionCostMismatch {
  agentId: string;
  totalOpenPositionsCostMinor: number;
  agentCashLedgerBalanceMinor: number;
  deltaMinor: number;
}

export interface PhaseMetric {
  phase: string;
  durationMs: number;
  dbQueries: number;
}

export interface FeeReconcileCheck {
  feeAccountId: string;
  treasuryAccountId: string;
  feeBalanceMinor: number;
  totalFeesCredited: number;
  treasuryBalanceMinor: number;
  deltaMinor: number;
}

export interface ReconcileReport {
  totalUsersChecked: number;
  mismatchCount: number;
  mismatches: ReconcileMismatch[];
  positionMismatches?: PositionCostMismatch[];
  feeCheck?: FeeReconcileCheck;
  metrics?: PhaseMetric[];
}

export const PLATFORM_TREASURY_ID = 'treasury';
export const FEE_ACCOUNT_ID = 'fee';
export const PLATFORM_PNL_ID = 'pnl';
export const WITHDRAWAL_SUSPENSE_ACCOUNT_ID = 'withdrawal_suspense';
export const DEFAULT_CURRENCY = 'USD';
export const MAX_SINGLE_DEPOSIT_MINOR = 100_000 * 100; // $100,000 in cents = 10,000,000
export const TRANSACTION_OPTIONS = { timeout: 60000, maxWait: 20000 };

export type LedgerAccountType = LedgerOwnerType;
export const LedgerAccountType = LedgerOwnerType;

@Injectable()
export class LedgerService implements OnModuleInit {
  private readonly logger = new Logger(LedgerService.name);
  private static platformAccountsCache = new Map<string, { treasury: LedgerAccount; fee: LedgerAccount; pnl: LedgerAccount }>();
  private static userAccountsCache = new Map<string, LedgerAccount>();
  private static agentAccountsCache = new Map<string, LedgerAccount>();

  static clearCache(): void {
    LedgerService.platformAccountsCache.clear();
    LedgerService.userAccountsCache.clear();
    LedgerService.agentAccountsCache.clear();
  }

  clearCache(): void {
    LedgerService.clearCache();
  }

  constructor(
    private prisma: PrismaService,
    @Optional() private readonly metricsService?: MetricsService,
  ) {}

  private get metrics(): MetricsService {
    return this.metricsService || MetricsService.getInstance();
  }

  async onModuleInit() {
    // Ensure compound unique index on LedgerAccount
    try {
      await (this.prisma as any).$runCommandRaw({
        createIndexes: 'LedgerAccount',
        indexes: [
          {
            key: { ownerType: 1, ownerId: 1, currency: 1 },
            name: 'ownerType_ownerId_currency',
            unique: true,
          },
        ],
      });
    } catch {}

    // Seed PLATFORM treasury, FEE, PNL, and WITHDRAWAL_SUSPENSE accounts per currency at boot
    await this.ensurePlatformAccounts(DEFAULT_CURRENCY);
  }

  async ensurePlatformAccounts(
    currency: string = DEFAULT_CURRENCY,
    tx?: Prisma.TransactionClient,
  ): Promise<{
    treasury: LedgerAccount;
    fee: LedgerAccount;
    pnl: LedgerAccount;
    suspense: LedgerAccount;
  }> {
    const client = tx || this.prisma;
    const cached = LedgerService.platformAccountsCache.get(currency);
    if (cached && (cached as any).suspense) {
      // Re-resolve if the account record returns zero rows in the current database
      const exists = await client.ledgerAccount.findUnique({
        where: { id: cached.treasury.id },
        select: { id: true },
      });
      if (exists) {
        return cached as any;
      }
      LedgerService.platformAccountsCache.delete(currency);
    }
    const treasury = await client.ledgerAccount.upsert({
      where: {
        ownerType_ownerId_currency: {
          ownerType: LedgerOwnerType.PLATFORM,
          ownerId: PLATFORM_TREASURY_ID,
          currency,
        },
      },
      update: {},
      create: {
        ownerType: LedgerOwnerType.PLATFORM,
        ownerId: PLATFORM_TREASURY_ID,
        currency,
        kind: LedgerAccountKind.ASSET,
      },
    });

    const fee = await client.ledgerAccount.upsert({
      where: {
        ownerType_ownerId_currency: {
          ownerType: LedgerOwnerType.FEE,
          ownerId: FEE_ACCOUNT_ID,
          currency,
        },
      },
      update: {},
      create: {
        ownerType: LedgerOwnerType.FEE,
        ownerId: FEE_ACCOUNT_ID,
        currency,
        kind: LedgerAccountKind.REVENUE,
      },
    });

    const pnl = await client.ledgerAccount.upsert({
      where: {
        ownerType_ownerId_currency: {
          ownerType: LedgerOwnerType.PLATFORM,
          ownerId: PLATFORM_PNL_ID,
          currency,
        },
      },
      update: {},
      create: {
        ownerType: LedgerOwnerType.PLATFORM,
        ownerId: PLATFORM_PNL_ID,
        currency,
        kind: LedgerAccountKind.EXPENSE,
      },
    });

    const suspense = await client.ledgerAccount.upsert({
      where: {
        ownerType_ownerId_currency: {
          ownerType: LedgerOwnerType.WITHDRAWAL_SUSPENSE,
          ownerId: WITHDRAWAL_SUSPENSE_ACCOUNT_ID,
          currency,
        },
      },
      update: {},
      create: {
        ownerType: LedgerOwnerType.WITHDRAWAL_SUSPENSE,
        ownerId: WITHDRAWAL_SUSPENSE_ACCOUNT_ID,
        currency,
        kind: LedgerAccountKind.LIABILITY,
      },
    });

    const result = { treasury, fee, pnl, suspense };
    if (!tx) LedgerService.platformAccountsCache.set(currency, result);
    return result;
  }

  async getOrCreateUserCashAccount(
    userId: string,
    currency: string = DEFAULT_CURRENCY,
    tx?: Prisma.TransactionClient,
  ): Promise<LedgerAccount> {
    const cacheKey = `${userId}:${currency}`;
    const client = tx || this.prisma;
    if (!tx && LedgerService.userAccountsCache.has(cacheKey)) {
      const cached = LedgerService.userAccountsCache.get(cacheKey)!;
      const exists = await client.ledgerAccount.findUnique({
        where: { id: cached.id },
        select: { id: true },
      });
      if (exists) {
        return cached;
      }
      LedgerService.userAccountsCache.delete(cacheKey);
    }
    const account = await client.ledgerAccount.upsert({
      where: {
        ownerType_ownerId_currency: {
          ownerType: LedgerOwnerType.USER,
          ownerId: userId,
          currency,
        },
      },
      update: {},
      create: {
        ownerType: LedgerOwnerType.USER,
        ownerId: userId,
        currency,
        kind: LedgerAccountKind.LIABILITY,
      },
    });
    if (!tx) LedgerService.userAccountsCache.set(cacheKey, account);
    return account;
  }

  async getOrCreateAgentAccount(
    agentId: string,
    currency: string = DEFAULT_CURRENCY,
    tx?: Prisma.TransactionClient,
  ): Promise<LedgerAccount> {
    const cacheKey = `${agentId}:${currency}`;
    const client = tx || this.prisma;
    if (!tx && LedgerService.agentAccountsCache.has(cacheKey)) {
      const cached = LedgerService.agentAccountsCache.get(cacheKey)!;
      const exists = await client.ledgerAccount.findUnique({
        where: { id: cached.id },
        select: { id: true },
      });
      if (exists) {
        return cached;
      }
      LedgerService.agentAccountsCache.delete(cacheKey);
    }
    const account = await client.ledgerAccount.upsert({
      where: {
        ownerType_ownerId_currency: {
          ownerType: LedgerOwnerType.AGENT,
          ownerId: agentId,
          currency,
        },
      },
      update: {},
      create: {
        ownerType: LedgerOwnerType.AGENT,
        ownerId: agentId,
        currency,
        kind: LedgerAccountKind.LIABILITY,
      },
    });
    if (!tx) LedgerService.agentAccountsCache.set(cacheKey, account);
    return account;
  }

  async getOrCreateAgentCashAccount(
    agentId: string,
    currency: string = DEFAULT_CURRENCY,
    tx?: Prisma.TransactionClient,
  ): Promise<LedgerAccount> {
    return this.getOrCreateAgentAccount(agentId, currency, tx);
  }

  async balanceOf(
    accountId: string,
    tx?: Prisma.TransactionClient,
    knownKind?: LedgerAccountKind,
  ): Promise<number> {
    const client = tx || this.prisma;
    let kind = knownKind;
    if (!kind) {
      const account = await client.ledgerAccount.findUnique({
        where: { id: accountId },
        select: { kind: true },
      });
      if (!account) {
        throw new NotFoundException(`Ledger account not found: ${accountId}`);
      }
      kind = account.kind;
    }

    const entries = await client.ledgerEntry.findMany({
      where: { accountId },
      select: { direction: true, amountMinor: true },
    });

    const isNormalDebit =
      kind === LedgerAccountKind.ASSET || kind === LedgerAccountKind.EXPENSE;

    return entries.reduce((sum, e) => {
      const isDebit = e.direction === LedgerEntryDirection.DEBIT;
      if (isNormalDebit) {
        // ASSET and EXPENSE: DEBIT - CREDIT
        return sum + (isDebit ? e.amountMinor : -e.amountMinor);
      } else {
        // LIABILITY and REVENUE: CREDIT - DEBIT
        return sum + (isDebit ? -e.amountMinor : e.amountMinor);
      }
    }, 0);
  }

  /**
   * Batched balance calculation for multiple accounts in a single indexed query.
   * Returns a Map<accountId, balanceMinor>.
   */
  async batchBalanceOf(
    accounts: Array<{ id: string; kind: LedgerAccountKind }>,
    tx?: Prisma.TransactionClient,
  ): Promise<Map<string, number>> {
    const client = tx || this.prisma;
    if (accounts.length === 0) return new Map();

    const accountIds = accounts.map((a) => a.id);

    // Group by accountId and direction using the indexed accountId filter
    const grouped = await client.ledgerEntry.groupBy({
      by: ['accountId', 'direction'],
      where: { accountId: { in: accountIds } },
      _sum: { amountMinor: true },
    });

    const debitsByAccount = new Map<string, number>();
    const creditsByAccount = new Map<string, number>();

    for (const g of grouped) {
      const amt = g._sum.amountMinor || 0;
      if (g.direction === LedgerEntryDirection.DEBIT) {
        debitsByAccount.set(g.accountId, amt);
      } else {
        creditsByAccount.set(g.accountId, amt);
      }
    }

    const balances = new Map<string, number>();
    for (const acc of accounts) {
      const debit = debitsByAccount.get(acc.id) || 0;
      const credit = creditsByAccount.get(acc.id) || 0;
      const isNormalDebit =
        acc.kind === LedgerAccountKind.ASSET || acc.kind === LedgerAccountKind.EXPENSE;
      const bal = isNormalDebit ? debit - credit : credit - debit;
      balances.set(acc.id, bal);
    }

    return balances;
  }

  async sumAllBalances(tx?: Prisma.TransactionClient): Promise<number> {
    const client = tx || this.prisma;
    const accounts = await client.ledgerAccount.findMany({
      select: { id: true, kind: true },
    });
    if (accounts.length === 0) return 0;

    const balanceMap = await this.batchBalanceOf(accounts, client);

    let total = 0;
    for (const acc of accounts) {
      const bal = balanceMap.get(acc.id) || 0;
      const isNormalDebit =
        acc.kind === LedgerAccountKind.ASSET || acc.kind === LedgerAccountKind.EXPENSE;
      if (isNormalDebit) {
        total += bal;
      } else {
        total -= bal;
      }
    }
    return total;
  }

  /**
   * Sums all client liabilities (USER and AGENT cash accounts).
   * For LIABILITY accounts, normal balance is CREDIT - DEBIT.
   */
  async totalClientLiability(
    currency: string = DEFAULT_CURRENCY,
    tx?: Prisma.TransactionClient,
  ): Promise<number> {
    const client = tx || this.prisma;
    const clientAccounts = await client.ledgerAccount.findMany({
      where: {
        currency,
        ownerType: { in: [LedgerOwnerType.USER, LedgerOwnerType.AGENT, LedgerOwnerType.WITHDRAWAL_SUSPENSE] },
        kind: LedgerAccountKind.LIABILITY,
      },
      select: { id: true },
    });
    if (clientAccounts.length === 0) return 0;
    const accountIds = clientAccounts.map((a) => a.id);
    const [credits, debits] = await Promise.all([
      client.ledgerEntry.aggregate({
        where: { accountId: { in: accountIds }, direction: LedgerEntryDirection.CREDIT },
        _sum: { amountMinor: true },
      }),
      client.ledgerEntry.aggregate({
        where: { accountId: { in: accountIds }, direction: LedgerEntryDirection.DEBIT },
        _sum: { amountMinor: true },
      }),
    ]);
    return (credits._sum.amountMinor || 0) - (debits._sum.amountMinor || 0);
  }

  /**
   * @deprecated Use totalClientLiability instead.
   */
  async totalUserLiability(
    currency: string = DEFAULT_CURRENCY,
    tx?: Prisma.TransactionClient,
  ): Promise<number> {
    return this.totalClientLiability(currency, tx);
  }

  async post(params: PostTransactionDto): Promise<LedgerTransaction & { entries: LedgerEntry[] }> {
    const currency = params.currency || DEFAULT_CURRENCY;

    const runInTx = async (tx: Prisma.TransactionClient) => {
      // 1. Duplicate idempotencyKey returns the existing transaction without posting
      const existing = await tx.ledgerTransaction.findUnique({
        where: { idempotencyKey: params.idempotencyKey },
        include: { entries: true },
      });
      if (existing) {
        return existing;
      }

      // 2. Validate inside the transaction, not before:
      // Rule a: at least two entries
      if (!params.entries || params.entries.length < 2) {
        throw new BadRequestException('Transaction must contain at least two entries.');
      }

      // Rule b: every amount > 0 integer
      for (const e of params.entries) {
        if (!Number.isInteger(e.amountMinor) || e.amountMinor <= 0) {
          throw new BadRequestException(
            `Every entry amount must be a positive integer minor unit, got ${e.amountMinor}.`,
          );
        }
      }

      // Rule c: sum of debits equals sum of credits
      let sumDebits = 0;
      let sumCredits = 0;
      for (const e of params.entries) {
        if (e.direction === 'DEBIT') {
          sumDebits += e.amountMinor;
        } else if (e.direction === 'CREDIT') {
          sumCredits += e.amountMinor;
        } else {
          throw new BadRequestException(`Invalid entry direction: ${e.direction}`);
        }
      }

      if (sumDebits !== sumCredits) {
        throw new BadRequestException(
          `Unbalanced transaction: sum of debits (${sumDebits}) must equal sum of credits (${sumCredits}).`,
        );
      }

      // Rule d: all same currency
      const accountIds = Array.from(new Set(params.entries.map((e) => e.accountId)));
      const accounts = await tx.ledgerAccount.findMany({
        where: { id: { in: accountIds } },
      });

      if (accounts.length !== accountIds.length) {
        throw new BadRequestException('One or more accountIds not found in ledger.');
      }

      for (const acc of accounts) {
        if (acc.currency !== currency) {
          throw new BadRequestException(
            `All accounts in transaction must share currency ${currency}, but account ${acc.id} is ${acc.currency}.`,
          );
        }
      }

      // 3. Create the immutable transaction and entries
      const createdTx = await tx.ledgerTransaction.create({
        data: {
          idempotencyKey: params.idempotencyKey,
          currency,
          refType: params.refType,
          refId: params.refId,
          entries: {
            create: params.entries.map((e) => ({
              accountId: e.accountId,
              direction: e.direction === 'DEBIT' ? LedgerEntryDirection.DEBIT : LedgerEntryDirection.CREDIT,
              amountMinor: e.amountMinor,
            })),
          },
        },
        include: { entries: true },
      });

      // 4. Execute atomic cache updater inside the transaction if provided
      if (params.cacheUpdater) {
        await params.cacheUpdater(tx);
      }

      return createdTx;
    };

    if (params.tx) {
      return await runInTx(params.tx);
    }
    return await this.prisma.$transaction(runInTx, TRANSACTION_OPTIONS);
  }

  async postTransfer(
    fromAccountId: string,
    toAccountId: string,
    amountMinor: number,
    ref?: {
      idempotencyKey?: string;
      refType?: string;
      refId?: string;
      currency?: string;
      cacheUpdater?: (tx: Prisma.TransactionClient) => Promise<void>;
      tx?: Prisma.TransactionClient;
    },
  ): Promise<LedgerTransaction & { entries: LedgerEntry[] }> {
    const idempotencyKey =
      ref?.idempotencyKey ||
      (ref?.refType && ref?.refId
        ? `transfer:${ref.refType}:${ref.refId}`
        : `transfer:${fromAccountId}:${toAccountId}:${Date.now()}:${randomUUID()}`);

    return this.post({
      idempotencyKey,
      currency: ref?.currency || DEFAULT_CURRENCY,
      refType: ref?.refType || 'TRANSFER',
      refId: ref?.refId,
      entries: [
        { accountId: fromAccountId, direction: 'DEBIT', amountMinor },
        { accountId: toAccountId, direction: 'CREDIT', amountMinor },
      ],
      cacheUpdater: ref?.cacheUpdater,
      tx: ref?.tx,
    });
  }

  /**
   * Posts trade execution fill:
   * Leg 1: User cash -> Agent cash for filledNotionalMinor
   * Leg 2: Fee leg Agent cash -> FEE account for feeMinor
   * Idempotency key: fill:${proposalId}
   * Updates User.testBalanceMinor cache atomically in same transaction.
   */
  async postExecutionFill(params: {
    userId: string;
    agentId: string;
    proposalId: string;
    filledNotionalMinor: number;
    feeMinor: number;
    currency?: string;
    tradeId?: string;
    idempotencyKey?: string;
    tx: Prisma.TransactionClient;
    incrementTradesToday?: boolean;
    resolvedAccounts?: {
      fee: LedgerAccount;
      userCash: LedgerAccount;
      agentCash: LedgerAccount;
    };
  }): Promise<LedgerTransaction & { entries: LedgerEntry[] }> {
    const currency = params.currency || DEFAULT_CURRENCY;
    const idempotencyKey = params.idempotencyKey || `fill:${params.proposalId}`;
    const tx = params.tx;

    // 1. Idempotency check
    const existing = await tx.ledgerTransaction.findUnique({
      where: { idempotencyKey },
      include: { entries: true },
    });
    if (existing) {
      return existing;
    }

    // 2. Use pre-resolved accounts when supplied by caller (avoids 3 redundant serial round-trips inside tx)
    const fee =
      params.resolvedAccounts?.fee ?? (await this.ensurePlatformAccounts(currency, tx)).fee;
    const userCash =
      params.resolvedAccounts?.userCash ??
      (await this.getOrCreateUserCashAccount(params.userId, currency, tx));
    const agentCash =
      params.resolvedAccounts?.agentCash ??
      (await this.getOrCreateAgentCashAccount(params.agentId, currency, tx));

    // 3. Balance verification inside transaction (uses known account kind to skip redundant findUnique)
    const userBal = await this.balanceOf(userCash.id, tx, userCash.kind);
    if (userBal < params.filledNotionalMinor) {
      throw new BadRequestException(
        `Insufficient ledger balance: available ${userBal} cents, required ${params.filledNotionalMinor} cents.`,
      );
    }

    // 4. Construct balanced entries
    const entries: Array<{
      accountId: string;
      direction: LedgerEntryDirection;
      amountMinor: number;
    }> = [
      {
        accountId: userCash.id,
        direction: LedgerEntryDirection.DEBIT,
        amountMinor: params.filledNotionalMinor,
      },
      {
        accountId: agentCash.id,
        direction: LedgerEntryDirection.CREDIT,
        amountMinor: params.filledNotionalMinor,
      },
    ];

    if (params.feeMinor > 0) {
      entries.push(
        {
          accountId: agentCash.id,
          direction: LedgerEntryDirection.DEBIT,
          amountMinor: params.feeMinor,
        },
        {
          accountId: fee.id,
          direction: LedgerEntryDirection.CREDIT,
          amountMinor: params.feeMinor,
        },
      );
    }

    // 5. Post transaction and entries
    const createdTx = await tx.ledgerTransaction.create({
      data: {
        idempotencyKey,
        currency,
        refType: 'TRADE_FILL',
        refId: params.tradeId ?? params.proposalId,
        entries: {
          create: entries,
        },
      },
      include: { entries: true },
    });

    // 6. Update user cache (and optional tradesToday counter) atomically in one write
    await tx.user.update({
      where: { id: params.userId },
      data: {
        testBalanceMinor: { decrement: params.filledNotionalMinor },
        liveBalanceMinor: { decrement: params.filledNotionalMinor },
        ...(params.incrementTradesToday ? { tradesToday: { increment: 1 } } : {}),
      },
    });

    return createdTx;
  }

  // SIGN: user profit DEBITS PnL (positive expense, platform loses). User loss CREDITS PnL.
  /**
   * Posts position closing settlement inside the caller's MongoDB transaction:
   * Realized PnL = proceeds − cost basis − fees.
   * Posts cash back to user, books difference against platform PnL account
   * (user profit debits PnL expense, user loss credits PnL expense).
   */
  async postPositionClose(params: {
    userId: string;
    agentId: string;
    positionId: string;
    proceedsMinor: number;
    feeMinor: number;
    costBasisMinor: number;
    currency?: string;
    tradeId?: string;
    idempotencyKey?: string;
    tx: Prisma.TransactionClient;
  }): Promise<{
    transaction: LedgerTransaction & { entries: LedgerEntry[] };
    realizedPnLMinor: number;
    netProceedsMinor: number;
  }> {
    const currency = params.currency || DEFAULT_CURRENCY;
    const idempotencyKey =
      params.idempotencyKey ||
      `close:${params.positionId}:${params.proceedsMinor}:${params.feeMinor}`;
    const netProceedsMinor = params.proceedsMinor - params.feeMinor;
    const realizedPnLMinor = netProceedsMinor - params.costBasisMinor;
    const tx = params.tx;

    const existing = await tx.ledgerTransaction.findUnique({
      where: { idempotencyKey },
      include: { entries: true },
    });
    if (existing) {
      return {
        transaction: existing,
        realizedPnLMinor,
        netProceedsMinor,
      };
    }

    const { fee, pnl } = await this.ensurePlatformAccounts(currency, tx);
    const userCash = await this.getOrCreateUserCashAccount(params.userId, currency, tx);
    const agentCash = await this.getOrCreateAgentCashAccount(params.agentId, currency, tx);

    const entries: Array<{
      accountId: string;
      direction: LedgerEntryDirection;
      amountMinor: number;
    }> = [];

    // 1. Release cost basis from agent cash
    if (params.costBasisMinor > 0) {
      entries.push({
        accountId: agentCash.id,
        direction: LedgerEntryDirection.DEBIT,
        amountMinor: params.costBasisMinor,
      });
    }

    // 2. Return net proceeds to user cash
    if (netProceedsMinor > 0) {
      entries.push({
        accountId: userCash.id,
        direction: LedgerEntryDirection.CREDIT,
        amountMinor: netProceedsMinor,
      });
    }

    // 3. Fee leg
    if (params.feeMinor > 0) {
      entries.push({
        accountId: fee.id,
        direction: LedgerEntryDirection.CREDIT,
        amountMinor: params.feeMinor,
      });
    }

    // 4. Difference booked to Platform PnL
    const delta = params.proceedsMinor - params.costBasisMinor;
    if (delta > 0) {
      entries.push({
        accountId: pnl.id,
        direction: LedgerEntryDirection.DEBIT,
        amountMinor: delta,
      });
    } else if (delta < 0) {
      entries.push({
        accountId: pnl.id,
        direction: LedgerEntryDirection.CREDIT,
        amountMinor: Math.abs(delta),
      });
    }

    const createdTx = await tx.ledgerTransaction.create({
      data: {
        idempotencyKey,
        currency,
        refType: 'POSITION_CLOSE',
        refId: params.tradeId ?? params.positionId,
        entries: {
          create: entries,
        },
      },
      include: { entries: true },
    });

    // Update user cache atomically in same transaction
    if (netProceedsMinor > 0) {
      await tx.user.update({
        where: { id: params.userId },
        data: {
          testBalanceMinor: { increment: netProceedsMinor },
          liveBalanceMinor: { increment: netProceedsMinor },
        },
      });
    }

    return {
      transaction: createdTx,
      realizedPnLMinor,
      netProceedsMinor,
    };
  }

  async deposit(
    userId: string,
    amountMinor: number,
    idempotencyKey?: string,
    refId?: string,
    tx?: Prisma.TransactionClient,
  ): Promise<{ transaction: LedgerTransaction; newBalanceMinor: number }> {
    if (amountMinor <= 0 || !Number.isInteger(amountMinor)) {
      throw new BadRequestException('Deposit amount must be a positive integer in minor units.');
    }

    if (amountMinor > MAX_SINGLE_DEPOSIT_MINOR) {
      throw new BadRequestException('Deposit amount exceeds maximum limit of $100,000.');
    }

    const { treasury } = await this.ensurePlatformAccounts(DEFAULT_CURRENCY, tx);
    const userAccount = await this.getOrCreateUserCashAccount(userId, DEFAULT_CURRENCY, tx);

    const txKey =
      idempotencyKey ||
      (refId ? `deposit:${userId}:${refId}` : `deposit:${userId}:${amountMinor}:${Date.now()}`);

    const ledgerTx = await this.postTransfer(treasury.id, userAccount.id, amountMinor, {
      idempotencyKey: txKey,
      refType: 'DEPOSIT',
      refId,
      tx,
      cacheUpdater: async (clientTx) => {
        // Cache User.testBalanceMinor, liveBalanceMinor, and Wallet.balanceMinor updated in the exact same transaction
        await clientTx.user.update({
          where: { id: userId },
          data: {
            testBalanceMinor: { increment: amountMinor },
            liveBalanceMinor: { increment: amountMinor },
          },
        });
        await clientTx.wallet.updateMany({
          where: { userId },
          data: {
            balanceMinor: { increment: amountMinor },
          },
        });
      },
    });

    const newBalanceMinor = await this.balanceOf(userAccount.id, tx);
    return { transaction: ledgerTx, newBalanceMinor };
  }

  async createWithdrawal(params: {
    userId: string;
    grossAmountMinor: number;
    feeMinor: number;
    netMinor: number;
    destinationAddress: string;
    idempotencyKey: string;
    currency?: string;
  }): Promise<{ withdrawal: Withdrawal; transaction: LedgerTransaction }> {
    const {
      userId,
      grossAmountMinor,
      feeMinor,
      netMinor,
      destinationAddress,
      idempotencyKey,
      currency = DEFAULT_CURRENCY,
    } = params;

    if (grossAmountMinor <= 0 || !Number.isInteger(grossAmountMinor)) {
      throw new BadRequestException('Gross withdrawal amount must be a positive integer in minor units.');
    }
    if (feeMinor < 0 || !Number.isInteger(feeMinor)) {
      throw new BadRequestException('Fee amount must be a non-negative integer in minor units.');
    }
    if (netMinor <= 0 || !Number.isInteger(netMinor)) {
      throw new BadRequestException('Net withdrawal amount must be a positive integer in minor units.');
    }
    if (feeMinor + netMinor !== grossAmountMinor) {
      throw new BadRequestException(
        `Withdrawal invariant violated: feeMinor (${feeMinor}) + netMinor (${netMinor}) !== grossAmountMinor (${grossAmountMinor}).`,
      );
    }
    if (!destinationAddress || !destinationAddress.trim()) {
      throw new BadRequestException('Destination address is required.');
    }

    const { fee, suspense } = await this.ensurePlatformAccounts(currency);
    const userAccount = await this.getOrCreateUserCashAccount(userId, currency);

    return await this.prisma.$transaction(async (tx) => {
      // 1. Idempotency check: duplicate key returns existing withdrawal
      const existing = await tx.withdrawal.findUnique({
        where: { idempotencyKey },
      });
      if (existing) {
        const ageMs = Date.now() - new Date(existing.createdAt).getTime();
        const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
        if (ageMs > SEVEN_DAYS_MS) {
          throw new BadRequestException('Idempotency key has expired (TTL 7 days).');
        }
        const existingTx = await tx.ledgerTransaction.findUnique({
          where: { idempotencyKey: `withdraw:reserve:${idempotencyKey}` },
          include: { entries: true },
        });
        return { withdrawal: existing, transaction: existingTx! };
      }

      // 2. Check sufficient balance inside transaction
      const currentBalanceMinor = await this.balanceOf(userAccount.id, tx);
      if (currentBalanceMinor < grossAmountMinor) {
        throw new BadRequestException(
          `Insufficient ledger balance: available ${currentBalanceMinor} cents, requested ${grossAmountMinor} cents.`,
        );
      }

      // 3. Create Withdrawal record status=PENDING
      const withdrawal = await tx.withdrawal.create({
        data: {
          userId,
          idempotencyKey,
          amountMinor: grossAmountMinor,
          feeMinor,
          netMinor,
          destinationAddress,
          status: WithdrawalStatus.PENDING,
        },
      });

      // 4. Post reserve transaction: DEBIT user cash (gross), CREDIT suspense (net), [CREDIT fee (fee)]
      const reserveEntries: Prisma.LedgerEntryUncheckedCreateWithoutTransactionInput[] = [
        {
          accountId: userAccount.id,
          direction: LedgerEntryDirection.DEBIT,
          amountMinor: grossAmountMinor,
        },
        {
          accountId: suspense.id,
          direction: LedgerEntryDirection.CREDIT,
          amountMinor: netMinor,
        },
      ];

      if (feeMinor > 0) {
        reserveEntries.push({
          accountId: fee?.id || 'fee',
          direction: LedgerEntryDirection.CREDIT,
          amountMinor: feeMinor,
        });
      }

      const ledgerTx = await tx.ledgerTransaction.create({
        data: {
          idempotencyKey: `withdraw:reserve:${idempotencyKey}`,
          currency,
          refType: 'WITHDRAW_RESERVE',
          refId: withdrawal.id,
          entries: {
            create: reserveEntries,
          },
        },
        include: { entries: true },
      });

      // 5. Update cached user balance (both caches derived from single cash account)
      await tx.user.update({
        where: { id: userId },
        data: {
          testBalanceMinor: { decrement: grossAmountMinor },
          liveBalanceMinor: { decrement: grossAmountMinor },
        },
      });
      await tx.wallet.updateMany({
        where: { userId },
        data: {
          balanceMinor: { decrement: grossAmountMinor },
        },
      });

      return { withdrawal, transaction: ledgerTx };
    }, TRANSACTION_OPTIONS);
  }

  async settleWithdrawal(
    withdrawalId: string,
    currency: string = DEFAULT_CURRENCY,
  ): Promise<{ withdrawal: Withdrawal; transaction: LedgerTransaction }> {
    const { treasury, fee, suspense } = await this.ensurePlatformAccounts(currency);

    return await this.prisma.$transaction(async (tx) => {
      const withdrawal = await tx.withdrawal.findUnique({
        where: { id: withdrawalId },
      });
      if (!withdrawal) {
        throw new NotFoundException(`Withdrawal not found: ${withdrawalId}`);
      }

      if (withdrawal.status === WithdrawalStatus.SETTLED) {
        const existingTx = await tx.ledgerTransaction.findUnique({
          where: { idempotencyKey: `withdraw:settle:${withdrawal.idempotencyKey}` },
          include: { entries: true },
        });
        return { withdrawal, transaction: existingTx! };
      }

      if (withdrawal.status !== WithdrawalStatus.PENDING) {
        throw new BadRequestException(
          `Cannot settle withdrawal ${withdrawalId} with status ${withdrawal.status}. Only PENDING withdrawals can be settled.`,
        );
      }

      // Update withdrawal to SETTLED
      const updated = await tx.withdrawal.update({
        where: { id: withdrawalId },
        data: {
          status: WithdrawalStatus.SETTLED,
          settledAt: new Date(),
        },
      });

      // Build settle entries: DEBIT suspense (net), CREDIT treasury (net)
      const entries: Prisma.LedgerEntryUncheckedCreateWithoutTransactionInput[] = [
        {
          accountId: suspense.id,
          direction: LedgerEntryDirection.DEBIT,
          amountMinor: withdrawal.netMinor,
        },
        {
          accountId: treasury.id,
          direction: LedgerEntryDirection.CREDIT,
          amountMinor: withdrawal.netMinor,
        },
      ];

      const ledgerTx = await tx.ledgerTransaction.create({
        data: {
          idempotencyKey: `withdraw:settle:${withdrawal.idempotencyKey}`,
          currency,
          refType: 'WITHDRAW_SETTLE',
          refId: withdrawal.id,
          entries: {
            create: entries,
          },
        },
        include: { entries: true },
      });

      // 2.2 Withdrawal notify: emit structured log line on settle
      this.logger.log(
        JSON.stringify({
          event: 'WITHDRAWAL_SETTLED',
          withdrawalId: updated.id,
          userId: updated.userId,
          grossAmountMinor: updated.amountMinor,
          feeMinor: updated.feeMinor,
          netMinor: updated.netMinor,
          destinationAddress: updated.destinationAddress,
          txHash: updated.txHash,
          timestamp: new Date().toISOString(),
        }),
      );

      return { withdrawal: updated, transaction: ledgerTx };
    }, TRANSACTION_OPTIONS);
  }

  async failWithdrawal(
    withdrawalId: string,
    failureReason: string = 'Withdrawal failed',
    currency: string = DEFAULT_CURRENCY,
  ): Promise<{ withdrawal: Withdrawal; transaction: LedgerTransaction }> {
    const { fee, suspense } = await this.ensurePlatformAccounts(currency);

    return await this.prisma.$transaction(async (tx) => {
      const withdrawal = await tx.withdrawal.findUnique({
        where: { id: withdrawalId },
      });
      if (!withdrawal) {
        throw new NotFoundException(`Withdrawal not found: ${withdrawalId}`);
      }

      if (withdrawal.status === WithdrawalStatus.FAILED) {
        const existingTx = await tx.ledgerTransaction.findUnique({
          where: { idempotencyKey: `withdraw:fail:${withdrawal.idempotencyKey}` },
          include: { entries: true },
        });
        return { withdrawal, transaction: existingTx! };
      }

      if (
        withdrawal.status !== WithdrawalStatus.PENDING &&
        withdrawal.status !== WithdrawalStatus.REORGED
      ) {
        throw new BadRequestException(
          `Cannot fail withdrawal ${withdrawalId} with status ${withdrawal.status}. Only PENDING or REORGED withdrawals can be failed.`,
        );
      }

      const userAccount = await this.getOrCreateUserCashAccount(withdrawal.userId, currency, tx);

      // Update withdrawal to FAILED
      const updated = await tx.withdrawal.update({
        where: { id: withdrawalId },
        data: {
          status: WithdrawalStatus.FAILED,
          failureReason,
        },
      });

      // Post fail reversal: DEBIT suspense (net), [DEBIT fee (fee)], CREDIT user cash (gross)
      const failEntries: Prisma.LedgerEntryUncheckedCreateWithoutTransactionInput[] = [
        {
          accountId: suspense.id,
          direction: LedgerEntryDirection.DEBIT,
          amountMinor: withdrawal.netMinor,
        },
        {
          accountId: userAccount.id,
          direction: LedgerEntryDirection.CREDIT,
          amountMinor: withdrawal.amountMinor,
        },
      ];

      if (withdrawal.feeMinor > 0) {
        failEntries.push({
          accountId: fee?.id || 'fee',
          direction: LedgerEntryDirection.DEBIT,
          amountMinor: withdrawal.feeMinor,
        });
      }

      const ledgerTx = await tx.ledgerTransaction.create({
        data: {
          idempotencyKey: `withdraw:fail:${withdrawal.idempotencyKey}`,
          currency,
          refType: 'WITHDRAW_FAIL',
          refId: withdrawal.id,
          entries: {
            create: failEntries,
          },
        },
        include: { entries: true },
      });

      // Re-credit user cache (both caches derived from single cash account)
      await tx.user.update({
        where: { id: withdrawal.userId },
        data: {
          testBalanceMinor: { increment: withdrawal.amountMinor },
          liveBalanceMinor: { increment: withdrawal.amountMinor },
        },
      });
      await tx.wallet.updateMany({
        where: { userId: withdrawal.userId },
        data: {
          balanceMinor: { increment: withdrawal.amountMinor },
        },
      });

      // 2.2 Withdrawal notify: emit structured log line on failure
      this.logger.log(
        JSON.stringify({
          event: 'WITHDRAWAL_FAILED',
          withdrawalId: updated.id,
          userId: updated.userId,
          grossAmountMinor: updated.amountMinor,
          failureReason: updated.failureReason,
          timestamp: new Date().toISOString(),
        }),
      );

      return { withdrawal: updated, transaction: ledgerTx };
    }, TRANSACTION_OPTIONS);
  }

  /**
   * @deprecated Blind settlement is disabled. Settling is exclusively the chain monitor's job.
   */
  async backfillWithdrawals(): Promise<number> {
    try {
      const result = await (this.prisma as any).withdrawal.updateMany({
        where: {
          status: { notIn: [WithdrawalStatus.PENDING, WithdrawalStatus.SETTLED, WithdrawalStatus.FAILED] },
        },
        data: {
          status: WithdrawalStatus.SETTLED,
        },
      });
      return result.count;
    } catch {
      return 0;
    }
  }

  /**
   * @deprecated Call createWithdrawal instead. Settling is exclusively the chain monitor's job.
   */
  async withdraw(
    userId: string,
    amountMinor: number,
    idempotencyKey?: string,
    refId?: string,
  ): Promise<{ transaction: LedgerTransaction; newBalanceMinor: number; withdrawal?: Withdrawal }> {
    if (amountMinor <= 0 || !Number.isInteger(amountMinor)) {
      throw new BadRequestException('Withdrawal amount must be a positive integer in minor units.');
    }

    const effectiveKey =
      idempotencyKey ||
      (refId ? `withdraw:${userId}:${refId}` : `withdraw:${userId}:${amountMinor}:${Date.now()}`);

    // Create withdrawal reservation (gross: amountMinor, fee: 0, net: amountMinor)
    const { withdrawal } = await this.createWithdrawal({
      userId,
      grossAmountMinor: amountMinor,
      feeMinor: 0,
      netMinor: amountMinor,
      destinationAddress: '0x0000000000000000000000000000000000000001',
      idempotencyKey: effectiveKey,
    });

    // Settle immediately for backward-compatibility with direct withdraw callers
    const settled = await this.settleWithdrawal(withdrawal.id);

    const userAccount = await this.getOrCreateUserCashAccount(userId, DEFAULT_CURRENCY);
    const newBalanceMinor = await this.balanceOf(userAccount.id);
    return { transaction: settled.transaction, newBalanceMinor, withdrawal: settled.withdrawal };
  }

  async adminAdjustBalance(
    userId: string,
    deltaMinor: number,
    reason: string,
    idempotencyKey?: string,
  ): Promise<{ transaction: LedgerTransaction; newBalanceMinor: number }> {
    if (!reason || !reason.trim()) {
      throw new BadRequestException('A reason string is strictly required for admin balance adjustments.');
    }

    if (deltaMinor === 0) {
      const userAccount = await this.getOrCreateUserCashAccount(userId, DEFAULT_CURRENCY);
      const currentBalanceMinor = await this.balanceOf(userAccount.id);
      const dummyTx = {
        id: 'no-op',
        idempotencyKey: 'no-op',
        refType: 'ADMIN_ADJUST',
        refId: userId,
        currency: DEFAULT_CURRENCY,
        createdAt: new Date(),
        entries: [],
      } as unknown as LedgerTransaction & { entries: LedgerEntry[] };
      return { transaction: dummyTx, newBalanceMinor: currentBalanceMinor };
    }

    const { treasury } = await this.ensurePlatformAccounts(DEFAULT_CURRENCY);
    const userAccount = await this.getOrCreateUserCashAccount(userId, DEFAULT_CURRENCY);

    const safeReason = reason.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const txKey =
      idempotencyKey ||
      `admin-adjust:${userId}:${deltaMinor}:${safeReason}:${Date.now()}`;

    let ledgerTx: LedgerTransaction;

    if (deltaMinor > 0) {
      // Platform treasury -> User cash
      ledgerTx = await this.postTransfer(treasury.id, userAccount.id, deltaMinor, {
        idempotencyKey: txKey,
        refType: 'ADMIN_ADJUST',
        refId: userId,
        cacheUpdater: async (tx) => {
          await tx.user.update({
            where: { id: userId },
            data: {
              testBalanceMinor: { increment: deltaMinor },
              liveBalanceMinor: { increment: deltaMinor },
            },
          });
        },
      });
    } else {
      // User cash -> Platform treasury
      const absDelta = Math.abs(deltaMinor);
      ledgerTx = await this.prisma.$transaction(async (tx) => {
        const existing = await tx.ledgerTransaction.findUnique({
          where: { idempotencyKey: txKey },
          include: { entries: true },
        });
        if (existing) return existing;

        const currentBalanceMinor = await this.balanceOf(userAccount.id, tx);
        if (currentBalanceMinor < absDelta) {
          throw new BadRequestException(
            `Insufficient ledger balance for downward adjustment: available ${currentBalanceMinor} cents, decrement ${absDelta} cents.`,
          );
        }

        const createdTx = await tx.ledgerTransaction.create({
          data: {
            idempotencyKey: txKey,
            currency: DEFAULT_CURRENCY,
            refType: 'ADMIN_ADJUST',
            refId: userId,
            entries: {
              create: [
                {
                  accountId: userAccount.id,
                  direction: LedgerEntryDirection.DEBIT,
                  amountMinor: absDelta,
                },
                {
                  accountId: treasury.id,
                  direction: LedgerEntryDirection.CREDIT,
                  amountMinor: absDelta,
                },
              ],
            },
          },
          include: { entries: true },
        });

        await tx.user.update({
          where: { id: userId },
          data: {
            testBalanceMinor: { decrement: absDelta },
            liveBalanceMinor: { decrement: absDelta },
          },
        });

        return createdTx;
      }, TRANSACTION_OPTIONS);
    }

    const newBalanceMinor = await this.balanceOf(userAccount.id);
    return { transaction: ledgerTx, newBalanceMinor };
  }

  async reconcile(options?: { autoFix?: boolean }): Promise<ReconcileReport> {
    const metrics: PhaseMetric[] = [];
    const getCount = () => (this.prisma as any).queryCount ?? 0;

    // Phase: account enumeration
    const tEnum = performance.now();
    const qEnum = getCount();
    const users = await this.prisma.user.findMany({
      select: { id: true, testBalanceMinor: true, liveBalanceMinor: true, mode: true },
    });
    metrics.push({
      phase: 'account enumeration',
      durationMs: performance.now() - tEnum,
      dbQueries: getCount() - qEnum,
    });

    // Phase: per-account balance aggregation
    const tAgg = performance.now();
    const qAgg = getCount();
    const userIds = users.map((u) => u.id);
    const [userAccounts, wallets] = await Promise.all([
      this.prisma.ledgerAccount.findMany({
        where: {
          ownerType: LedgerOwnerType.USER,
          ownerId: { in: userIds },
          currency: DEFAULT_CURRENCY,
        },
      }),
      this.prisma.wallet.findMany({
        where: {
          userId: { in: userIds },
        },
        select: { id: true, userId: true, balanceMinor: true },
      }),
    ]);
    const userAccountMap = new Map(userAccounts.map((a) => [a.ownerId, a]));
    const walletMap = new Map(wallets.map((w) => [w.userId, w]));

    for (const u of users) {
      if (!userAccountMap.has(u.id)) {
        const acc = await this.getOrCreateUserCashAccount(u.id, DEFAULT_CURRENCY);
        userAccountMap.set(u.id, acc);
      }
    }

    const accountsToQuery = Array.from(userAccountMap.values()).map((a) => ({
      id: a.id,
      kind: a.kind,
    }));
    const balanceMap = await this.batchBalanceOf(accountsToQuery);

    const mismatches: ReconcileMismatch[] = [];
    for (const u of users) {
      const userAccount = userAccountMap.get(u.id)!;
      const ledgerBalanceMinor = balanceMap.get(userAccount.id) || 0;
      const deltaMinor = ledgerBalanceMinor - u.testBalanceMinor;

      if (u.mode === 'LIVE') {
        const liveDeltaMinor = ledgerBalanceMinor - (u.liveBalanceMinor ?? 0);
        if (liveDeltaMinor !== 0) {
          mismatches.push({
            userId: u.id,
            accountId: userAccount.id,
            cachedBalanceMinor: u.liveBalanceMinor ?? 0,
            ledgerBalanceMinor,
            deltaMinor: liveDeltaMinor,
            type: 'USER_LIVE_CACHE',
          });
          if (options?.autoFix) {
            await this.prisma.user.update({
              where: { id: u.id },
              data: {
                liveBalanceMinor: ledgerBalanceMinor,
                liveBalance: ledgerBalanceMinor / 100,
              },
            });
            this.metrics.increment('USER_LIVE_CACHE');
          }
        }
      } else {
        const deltaMinor = ledgerBalanceMinor - u.testBalanceMinor;
        if (deltaMinor !== 0) {
          mismatches.push({
            userId: u.id,
            accountId: userAccount.id,
            cachedBalanceMinor: u.testBalanceMinor,
            ledgerBalanceMinor,
            deltaMinor,
            type: 'USER_CACHE',
          });
        }
      }

      // Reconcile Wallet.balanceMinor vs balanceOf(userCash)
      const wallet = walletMap.get(u.id);
      if (wallet) {
        const walletDeltaMinor = ledgerBalanceMinor - wallet.balanceMinor;
        if (walletDeltaMinor !== 0) {
          mismatches.push({
            userId: u.id,
            accountId: userAccount.id,
            cachedBalanceMinor: wallet.balanceMinor,
            ledgerBalanceMinor,
            deltaMinor: walletDeltaMinor,
            type: 'WALLET_MIRROR',
          });
        }
      }
    }
    metrics.push({
      phase: 'per-account balance aggregation',
      durationMs: performance.now() - tAgg,
      dbQueries: getCount() - qAgg,
    });

    // Phase: position-cost check
    const tPos = performance.now();
    const qPos = getCount();
    const agents = await this.prisma.agent.findMany({ select: { id: true } });
    const agentIds = agents.map((a) => a.id);

    // Group open positions cost in 1 query
    const positionCosts = await this.prisma.position.groupBy({
      by: ['agentId'],
      where: { agentId: { in: agentIds }, status: 'OPEN' },
      _sum: { costMinor: true },
    });
    const costByAgent = new Map(
      positionCosts.map((p) => [p.agentId, p._sum.costMinor || 0]),
    );

    // Fetch all agent ledger accounts in 1 query
    const agentAccounts = await this.prisma.ledgerAccount.findMany({
      where: {
        ownerType: LedgerOwnerType.AGENT,
        ownerId: { in: agentIds },
        currency: DEFAULT_CURRENCY,
      },
    });

    // Batch calculate agent balances in 1 query
    const agentBalanceMap = await this.batchBalanceOf(
      agentAccounts.map((a) => ({ id: a.id, kind: a.kind })),
    );

    const positionMismatches: PositionCostMismatch[] = [];
    for (const agentAccount of agentAccounts) {
      const agentId = agentAccount.ownerId;
      const totalCostMinor = costByAgent.get(agentId) || 0;
      const agentBalance = agentBalanceMap.get(agentAccount.id) || 0;
      const delta = agentBalance - totalCostMinor;
      if (delta !== 0) {
        positionMismatches.push({
          agentId,
          totalOpenPositionsCostMinor: totalCostMinor,
          agentCashLedgerBalanceMinor: agentBalance,
          deltaMinor: delta,
        });
      }
    }
    metrics.push({
      phase: 'position-cost check',
      durationMs: performance.now() - tPos,
      dbQueries: getCount() - qPos,
    });

    // Phase: FEE-vs-treasury check (Step 2.3)
    const tFee = performance.now();
    const qFee = getCount();
    const { treasury, fee } = await this.ensurePlatformAccounts(DEFAULT_CURRENCY);
    const [feeBalanceMinor, treasuryBalanceMinor] = await Promise.all([
      this.balanceOf(fee.id),
      this.balanceOf(treasury.id),
    ]);

    const feeAggregate = await this.prisma.ledgerEntry.aggregate({
      where: { accountId: fee.id, direction: LedgerEntryDirection.CREDIT },
      _sum: { amountMinor: true },
    });
    const totalFeesCredited = feeAggregate._sum.amountMinor || 0;

    const feeCheck: FeeReconcileCheck = {
      feeAccountId: fee.id,
      treasuryAccountId: treasury.id,
      feeBalanceMinor,
      totalFeesCredited,
      treasuryBalanceMinor,
      deltaMinor: feeBalanceMinor - totalFeesCredited,
    };

    metrics.push({
      phase: 'FEE-vs-treasury check',
      durationMs: performance.now() - tFee,
      dbQueries: getCount() - qFee,
    });

    return {
      totalUsersChecked: users.length,
      mismatchCount: mismatches.length,
      mismatches,
      positionMismatches,
      feeCheck,
      metrics,
    };
  }

  async correctUserLiveCache(userId: string): Promise<number> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, liveBalanceMinor: true },
    });
    if (!user) return 0;
    const userAcc = await this.getOrCreateUserCashAccount(userId);
    const ledgerBalanceMinor = await this.balanceOf(userAcc.id);
    const deltaMinor = ledgerBalanceMinor - (user.liveBalanceMinor ?? 0);
    if (deltaMinor !== 0) {
      await this.prisma.user.update({
        where: { id: userId },
        data: {
          liveBalanceMinor: ledgerBalanceMinor,
          liveBalance: ledgerBalanceMinor / 100,
        },
      });
      this.metrics.increment('USER_LIVE_CACHE');
    }
    return ledgerBalanceMinor;
  }

  async postCorrection(
    userId: string,
    deltaMinor: number,
    reason: string,
  ): Promise<LedgerTransaction & { entries: LedgerEntry[] }> {
    if (!reason || !reason.trim()) {
      throw new BadRequestException('A reason is required to post a ledger correction.');
    }

    const { treasury } = await this.ensurePlatformAccounts(DEFAULT_CURRENCY);
    const userAccount = await this.getOrCreateUserCashAccount(userId, DEFAULT_CURRENCY);

    const safeReason = reason.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const idempotencyKey = `correction:${userId}:${deltaMinor}:${safeReason}:${Date.now()}`;

    if (deltaMinor > 0) {
      return this.postTransfer(treasury.id, userAccount.id, deltaMinor, {
        idempotencyKey,
        refType: 'CORRECTION',
        refId: userId,
      });
    } else {
      const absDelta = Math.abs(deltaMinor);
      return this.postTransfer(userAccount.id, treasury.id, absDelta, {
        idempotencyKey,
        refType: 'CORRECTION',
        refId: userId,
      });
    }
  }

  async cleanupExpiredIdempotencyKeys(olderThanDays = 7): Promise<{ expiredCount: number }> {
    const cutoff = new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000);
    const expired = await this.prisma.withdrawal.findMany({
      where: {
        createdAt: { lt: cutoff },
        status: { in: [WithdrawalStatus.SETTLED, WithdrawalStatus.FAILED] },
      },
      select: { id: true, idempotencyKey: true },
    });
    let count = 0;
    for (const w of expired) {
      if (!w.idempotencyKey.includes(':expired:')) {
        await this.prisma.withdrawal.update({
          where: { id: w.id },
          data: { idempotencyKey: `${w.idempotencyKey}:expired:${Date.now()}` },
        });
        count++;
      }
    }
    return { expiredCount: count };
  }
}
